import {discovery, api, model} from 'node-hue-api';
import Bridge from "../../../../data/models/light/hue/Bridge";
import _ from "lodash";
import {NextFunction, Request, Response} from "express";
import Light from "../../../../data/models/light/hue/Light";
import ObjectIdVerifier from "../../../../lib/api/ObjectIdVerifier";
import { describeError, HttpError, notFound, sendError } from "../../../../lib/api/errors";
import { isIPv4 } from "node:net";
import { log } from "../../../../lib/logger";
import { withDeleted } from "../../../../lib/api/softDelete";

const SCOPE = "HUE";

const appName = 'node-hue-api';
const deviceName = 'helix';

type LightsType = model.Light | model.Luminaire | model.Lightsource;

/**
 * Searches for bridges in the network using the nupnp discovery method.
 * Utilizes the discovery.nupnpSearch() function to find and return a list of bridge details.
 *
 * @return {Promise<Array<Object>>} A promise that resolves to an array of bridge objects. Each object contains details about a found bridge.
 */
/**
 * The bridges: at the address given, or else found on the local network
 * (mDNS), or else through the Philips service (internet needed).
 */
async function searchBridges(ip?: string): Promise<Array<any>> {
    if (ip) {
        if (!isIPv4(ip)) throw new HttpError(400, "Adresse IP du pont invalide (par exemple 192.168.1.20).");
        return [{ ipaddress: ip }];
    }
    const local = await Promise.resolve().then(() => discovery.mdnsSearch(5000)).catch((error: any) => {
        log.debug(SCOPE, "mDNS search failed.", error);
        return [];
    });
    const found = (local as any[]).filter((bridge) => bridge?.ipaddress);
    if (found.length) return found;
    try {
        return (await discovery.nupnpSearch()).filter((bridge: any) => bridge?.ipaddress);
    } catch (error) {
        log.warn(SCOPE, "The Philips discovery service could not be reached.", error);
        return [];
    }
}

/**
 * Discovers and configures bridges on the local network, including associated lights. Handles creating new bridges, updating existing ones, and linking users to bridge configurations.
 *
 * @param {Request} req - The HTTP request object provided by the express middleware.
 * @param {Response} res - The HTTP response object for sending responses back to the client.
 * @param {NextFunction} next - The next middleware function in the express request lifecycle.
 * @return {Promise<Response>} No return value. Sends the appropriate HTTP response based on the discovery process, including discovered bridges and errors.
 */
async function discoverBridge(req: Request, res: Response, next: NextFunction): Promise<Response> {
    let bridgesFound: any[];
    try {
        bridgesFound = await searchBridges(typeof req.query.ip === "string" && req.query.ip ? req.query.ip : undefined);
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible de chercher les ponts Hue.");
    }
    if (bridgesFound.length === 0) {
        log.info(SCOPE, "No bridge discovered.");
        return notFound(res, "Aucun pont Hue trouvé sur le réseau. Saisissez son adresse IP (elle se lit dans l’application Hue : Réglages > Ponts Hue).");
    }

    const discoveredBridges = [];
    const errors = [];

    for (const currentBridge of bridgesFound) {
        // A bridge in the trash is found again too: adding it back takes it out of the trash, with its pairing.
        const bridges = (await Bridge.find(withDeleted({ip: currentBridge.ipaddress})))
            .sort((a: any, b: any) => Number(!_.isNil(a.deletedAt)) - Number(!_.isNil(b.deletedAt)));
        const known = bridges.length > 0 && !_.isNil(bridges[0].user) ? bridges[0] : null;
        let bridge: any = known ?? bridges[0] ?? null;
        if (bridge && !_.isNil(bridge.deletedAt)) {
            bridge.deletedAt = null;
            log.info(SCOPE, `Bridge ${bridge._id} taken out of the trash`);
        }
        let created = false;
        try {
            if (!known) {
                // Pairing: answers only while the link button of the bridge is pressed.
                const unauthenticatedApi = await api.createLocal(currentBridge.ipaddress).connect();
                const createdUser = await unauthenticatedApi.users.createUser(appName, deviceName);
                if (!bridge) {
                    bridge = await Bridge.create({ ip: currentBridge.ipaddress });
                    created = true;
                }
                bridge.user = createdUser.username;
                bridge.clientKey = createdUser.clientkey;
                await bridge.save();
            }

            const authenticatedApi = await api.createLocal(currentBridge.ipaddress).connect(bridge.user);
            const bridgeConfig = await authenticatedApi.configuration.getConfiguration();
            bridge.name = bridgeConfig.name;
            await bridge.save();

            const lights: LightsType[] = await authenticatedApi.lights.getAll();
            const foundLights = [];
            for (const light of lights) {
                // A light put in the trash stays there (and is not created again).
                const lightsKnown = await Light.find(withDeleted({idHue: String(light.id)}));
                if (lightsKnown.some((known: any) => !_.isNil(known.deletedAt))) continue;
                if (lightsKnown.length === 0) {
                    const createdLight = await Light.create({
                        idHue: String(light.id),
                        name: light.name,
                        state: light.state,
                        bridge: bridge._id,
                        productname: light.getAttributeValue('productname')
                    });
                    foundLights.push(createdLight);
                } else {
                    foundLights.push(lightsKnown[0]);
                }
            }

            discoveredBridges.push({bridge, foundLights});
        } catch (err: any) {
            errors.push(err);
            // A bridge saved without credentials would only fail afterwards.
            if (created && bridge && _.isNil(bridge.user)) await Bridge.deleteOne({ _id: bridge._id }).catch(() => undefined);
        }
    }

    if (errors.length > 0) {
        const messages: string[] = [];
        if (discoveredBridges.length > 0) {
            messages.push(`${discoveredBridges.length} pont(s) Hue trouvé(s), mais avec des erreurs.`);
        }
        for (const err of errors) {
            log.error(SCOPE, "Bridge discovery failed", err);
            // 101: the link button of the bridge was not pressed.
            if (typeof err?.getHueErrorType === "function" && err.getHueErrorType() === 101) {
                messages.push("Appuyez sur le bouton du pont Hue, puis relancez la recherche.");
            } else {
                messages.push(describeError(err, `Le pont Hue n’a pas pu être configuré.`).message.replace("L'appareil ne répond pas.", "Le pont ne répond pas à cette adresse."));
            }
        }
        return res.status(409).json({ message: [...new Set(messages)].join(" "), details: messages });
    }

    if (discoveredBridges.length > 0) {
        return res.status(201).send(discoveredBridges);
    } else {
        return res.sendStatus(204);
    }
}

/**
 * Retrieves the configuration of a bridge based on the provided bridge ID in the request.
 * If the bridge is found, attempts to establish a connection and fetch the current configuration.
 * Responds with the configuration data or appropriate status codes based on the outcome.
 *
 * @param {Request} req - The HTTP request object containing the bridge ID in the path parameters.
 * @param {Response} res - The HTTP response object used to send the configuration or status code back to the client.
 * @param {NextFunction} next - The next middleware function in the request-response cycle.
 * @return {Promise<Response>} A Promise that resolves when the process completes, sending the bridge configuration, a 404 status code if not found, or a 500 status code on error.
 */
async function getBridgeConfiguration(req: Request, res: Response, next: NextFunction): Promise<Response> {
    const invalid = ObjectIdVerifier(["id"], req, res, next);
    if (invalid) return invalid;

    const bridge = await Bridge.findById(req.params.id);

    if (bridge) {
        try {
            const authenticatedApi = await api.createLocal(bridge.ip).connect(bridge.user);
            const bridgeConfig = await authenticatedApi.configuration.getConfiguration();

            return res.send(bridgeConfig);
        } catch(error: any) {
            return sendError(res, SCOPE, error, `Impossible de lire la configuration du pont ${bridge.name ?? ""}.`.replace(" .", "."));
        }
    }

    return notFound(res, "Pont Hue introuvable.");
}

/**
 * Retrieves a list of lights associated with a specific bridge.
 *
 * @param {Request} req - The HTTP request object, containing the bridge ID in the parameters.
 * @param {Response} res - The HTTP response object used to send the response.
 * @param {NextFunction} next - The next middleware function in the request-response cycle.
 * @return {Promise<Response>} Resolves with a response containing the list of lights if the bridge exists,
 *                         or a 404 status code if the bridge is not found.
 */
async function getLights(req: Request, res: Response, next: NextFunction): Promise<Response> {
    const invalid = ObjectIdVerifier(["idBridge"], req, res, next);
    if (invalid) return invalid;

    const bridge = await Bridge.findById(req.params.idBridge);
    const lights = await Light.find({ bridge: req.params.idBridge });

    if (bridge) {
        return res.send(lights);
    }

    return notFound(res, "Pont Hue introuvable.");
}

/**
 * Retrieves a light resource by its ID and associated bridge ID.
 *
 * @param {Request} req - The HTTP request object, containing route parameters `id` and `idBridge` for the light and bridge respectively.
 * @param {Response} res - The HTTP response object used to send the retrieved light data or a status code.
 * @param {NextFunction} next - The function to pass control to the next middleware in the stack.
 * @return {Promise<Response>} Resolves with the light object if found, or sends a 404 status code if not found.
 */
async function getLight(req: Request, res: Response, next: NextFunction): Promise<Response> {
    const invalid = ObjectIdVerifier(["id", "idBridge"], req, res, next);
    if (invalid) return invalid;

    const bridge = await Bridge.findById(req.params.idBridge);
    const light = await Light.findById(req.params.id);

    if (bridge && light) {
        return res.send(light);
    }

    return notFound(res, "Lumière introuvable.");
}

/**
 * Retrieves the state of a specific light by interacting with the associated bridge.
 *
 * @param {Request} req - The HTTP request object containing parameters such as `id` and `idBridge`.
 * @param {Response} res - The HTTP response object used to send back the light state or error information.
 * @param {NextFunction} next - The NextFunction callback for passing control to the next middleware.
 * @return {Promise<Response>} A promise that resolves with the light state if successful, or an HTTP error status otherwise.
 */
async function getLightState(req: Request, res: Response, next: NextFunction): Promise<Response> {
    const invalid = ObjectIdVerifier(["id", "idBridge"], req, res, next);
    if (invalid) return invalid;

    const bridge = await Bridge.findById(req.params.idBridge);
    const light = await Light.findById(req.params.id);

    if (bridge && light) {
        try {
            const authenticatedApi = await api.createLocal(bridge.ip).connect(bridge.user);
            const lightInformation = await authenticatedApi.lights.getLightState(light.idHue);

            return res.send(lightInformation);
        } catch (error: any) {
            return sendError(res, SCOPE, error, `Impossible de lire l’état de « ${light.name} ».`);
        }
    }

    return notFound(res, "Lumière introuvable.");
}

/**
 * Updates the state of a light associated with a specific bridge using the provided parameters.
 *
 * @param {Request} req - The HTTP request object containing parameters and body data.
 *                         Expected parameters: `id` (light ID), `idBridge` (bridge ID).
 *                         Expected body properties:
 *                         - `power` (string): "on" or "off" to control light power state.
 *                         - `brightness` (number): Integer value for light brightness.
 *                         - `color` (object): Object containing `hue`, `saturation`, and `brightness` properties for light color configuration.
 * @param {Response} res - The HTTP response object for sending the response.
 * @param {NextFunction} next - The next middleware function in the execution chain.
 * @return {Promise<Response>} Resolves with an HTTP response indicating:
 *                             - 200 if the light state is successfully updated.
 *                             - 400 if request validation fails.
 *                             - 404 if light or bridge is not found.
 *                             - 500 if an error occurs during state update.
 */
async function setLightState(req: Request, res: Response, next: NextFunction): Promise<Response> {
    const invalid = ObjectIdVerifier(["id", "idBridge"], req, res, next);
    if (invalid) return invalid;

    const bridge = await Bridge.findById(req.params.idBridge);
    const light = await Light.findById(req.params.id);

    if (bridge && light) {
        const state = new model.LightState();
        const power: string = req.body.power;
        const brightness: number = req.body.brightness;
        const color: { hue: number, saturation: number, brightness: number } = req.body.color;

        if (!_.isNil(power)) {
            if (power === "on") {
                state.on();
            } else if (power === "off") {
                state.off();
            }
        }

        if (!_.isNil(color)) {
            state.hsl(color.hue, color.saturation, color.brightness);
        }

        if (!_.isNil(brightness)) {
            state.brightness(brightness);
        }

        try {
            const authenticatedApi = await api.createLocal(bridge.ip).connect(bridge.user);
            await authenticatedApi.lights.setLightState(light.idHue, state);
            return res.sendStatus(200);
        } catch (error: any) {
            return sendError(res, SCOPE, error, `Impossible de changer « ${light.name} ».`);
        }
    }

    return notFound(res, "Lumière introuvable.");
}

export {discoverBridge, getBridgeConfiguration, getLights, getLight, getLightState, setLightState};
