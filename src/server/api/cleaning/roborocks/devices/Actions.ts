import { NextFunction, Request, Response } from "express";
import _ from "lodash";

import Roborock, { RoborockDocument } from "../../../../data/models/cleaning/roborock/Roborock";
import { log } from "../../../../lib/logger";
import { MiioError, MiioTimeoutError, MiioTokenError } from "../../../../lib/xiaomi/miio/MiioClient";
import {
    onTokenRenewed, UnsupportedVacuumError, VACUUM_ACTIONS, VacuumAction, VacuumDriver, vacuumClient, vacuumDriver, vacuumInfo,
} from "../../../../lib/xiaomi/vacuum";
import { EncryptedMapError, RobotNotInAccountError, robotMap, UndecryptableMapError } from "../../../../lib/xiaomi/vacuum/map";
import ConfigurationHistory from "../../../../lib/api/ConfigurationHistory";
import { cloud, cloudDevices, NotSignedInError, syncSession } from "../../../../lib/xiaomi/cloud/session";
import { notFound, reply, sendError } from "../../../../lib/api/errors";
import { observeVacuumLater } from "../../../../lib/notifications/VacuumMonitor";

/**
 * Robot vacuums (Xiaomi, Roborock): state and control, whatever the protocol
 * of the robot (see lib/xiaomi/vacuum). Requests that carry a
 * `cronExpression` are turned into schedules by the schedules-and-scenes
 * middleware before reaching these handlers.
 */

const SCOPE = "VACUUM";

/** Names of the first version of the API (miIO commands of the Roborock robots). */
const LEGACY_ACTIONS: { [name: string]: VacuumAction } = {
    app_start: "start",
    app_pause: "pause",
    app_stop: "stop",
    app_charge: "dock",
    find_me: "locate",
};

// A robot that refused its token: the new one, taken from the Xiaomi account, is saved
// like an edit (the previous configuration can be restored).
onTokenRenewed(async (robotId, token) => {
    const robot = await Roborock.findById(robotId);
    if (!robot || robot.token === token) return;
    await ConfigurationHistory.record(Roborock, robotId, ConfigurationHistory.snapshotOf(robot));
    robot.token = token;
    await robot.save();
    log.info(SCOPE, `${robot.name}: token renewed from the Xiaomi account`);
});

type RobotHandler = (robot: RoborockDocument, req: Request, res: Response) => Promise<Response>;

/** Finds the robot, runs the handler, and turns the errors into HTTP answers. */
const withRobot = (handler: RobotHandler, fallback = "Le robot n’a pas pu exécuter la demande.") => async (req: Request, res: Response, _next: NextFunction): Promise<Response> => {
    let robot: RoborockDocument | null = null;
    try {
        robot = await Roborock.findById(req.params.id);
        // The Xiaomi session saved by another instance of the server, if any.
        await syncSession();
        if (!robot) return notFound(res, "Robot introuvable.");
        return await handler(robot, req, res);
    } catch (error: any) {
        const name = robot ? `${robot.name} (${robot.ip})` : String(req.params.id);
        // The detail (stack) is written by sendError for the unexpected errors.
        log.warn(SCOPE, `${name}: ${error?.message ?? error}`);
        if (error instanceof MiioTokenError) return reply(res, 502, "Le robot répond mais refuse les commandes : vérifiez son jeton (il change quand le robot est réinitialisé ou réassocié).");
        if (error instanceof MiioTimeoutError) return reply(res, 504, "Le robot ne répond pas : vérifiez son adresse IP et qu’il est allumé.");
        if (error instanceof UnsupportedVacuumError) return reply(res, 501, `Ce modèle de robot (${error.model}) n’est pas encore pris en charge.`);
        if (error instanceof MiioError) return reply(res, 502, `Le robot a refusé la commande (${error.method}, code ${error.code}).`);
        if (error instanceof NotSignedInError) return reply(res, 401, "Connectez-vous au compte Xiaomi (dans les réglages du robot) pour continuer.");
        if (error instanceof RobotNotInAccountError) return reply(res, 404, "Ce robot n’apparaît pas dans le compte Xiaomi connecté.");
        if (error instanceof EncryptedMapError) return reply(res, 501, "Les cartes de ce modèle sont chiffrées d’une façon que Helix ne sait pas encore lire.");
        if (error instanceof UndecryptableMapError) return reply(res, 502, "La carte reçue du compte Xiaomi n’a pas pu être déchiffrée : le format de ce robot a peut-être changé.");
        if (/needs an IP address and a token/.test(error?.message ?? "")) return reply(res, 400, "Renseignez l’adresse IP et le jeton du robot (ou prenez-les du compte Xiaomi).");
        if (/token must be 32 hexadecimal/.test(error?.message ?? "")) return reply(res, 400, "Le jeton du robot doit faire 32 caractères hexadécimaux.");
        if (/wrong checksum/.test(error?.message ?? "")) return reply(res, 502, "Le robot répond mais son jeton ne correspond pas : vérifiez-le.");
        return sendError(res, SCOPE, error, fallback);
    }
};

const driverOf = (robot: RoborockDocument): Promise<VacuumDriver> => vacuumDriver(String(robot._id), robot);

/** GET /:id/info: what the robot says about itself (model, firmware, network…). */
const info = withRobot(async (robot, _req, res) => {
    const answer = await vacuumInfo(String(robot._id), robot);
    // The token of the robot is not given back.
    return res.status(200).json(_.omit(answer, ["token"]));
}, "Impossible de lire les informations du robot.");

/** GET /:id/capabilities: the actions the robot accepts. */
const capabilities = withRobot(async (robot, _req, res) => {
    const driver = await driverOf(robot);
    return res.status(200).send([...VACUUM_ACTIONS, ...(driver.fanSpeeds().length ? ["fanSpeed"] : [])]);
});

/** GET /:id/capabilities/state: the state of the robot. */
const state = withRobot(async (robot, _req, res) => {
    const driver = await driverOf(robot);
    const status = await driver.status();
    // End of cleaning, errors: notified (see VacuumMonitor).
    observeVacuumLater(robot, status);
    return res.status(200).json(status);
}, "Impossible de lire l’état du robot.");

/** GET /:id/capabilities/state/:data: one value of the state. */
const stateValue = withRobot(async (robot, req, res) => {
    const driver = await driverOf(robot);
    const status: any = await driver.status();
    const value = status[req.params.data as string];
    if (value === undefined) return notFound(res, `Le robot ne donne pas « ${req.params.data} ».`);
    return res.status(200).send(String(value));
});

/**
 * POST /:id/capabilities/control {action, data}: start, pause, resume, stop,
 * dock, locate, or fanSpeed (with the speed in `data`). The names of the first
 * version (app_start, app_charge…) are still accepted.
 */
const control = withRobot(async (robot, req, res) => {
    const requested = String(req.body?.action ?? "");
    const driver = await driverOf(robot);
    if (requested === "fanSpeed") {
        const value = Number(req.body?.data);
        if (!Number.isFinite(value)) return reply(res, 400, "Choisissez une puissance d’aspiration.");
        if (!driver.fanSpeeds().some((speed) => speed.value === value)) return reply(res, 400, `Puissance d’aspiration inconnue : ${req.body?.data}.`);
        log.info(SCOPE, `${robot.name}: fan speed ${value}`);
        await driver.setFanSpeed(value);
        return res.status(200).json(await driver.status());
    }
    const action = (LEGACY_ACTIONS[requested] ?? requested) as VacuumAction;
    if (!VACUUM_ACTIONS.includes(action)) return reply(res, 404, `Action inconnue : ${requested}.`);
    // "start" with a mode (vacuum, mop, both): one of the cleaningModes of the state.
    let cleaningMode: number | undefined;
    if (action === "start" && req.body?.data !== undefined && req.body?.data !== null && req.body?.data !== "") {
        cleaningMode = Number(req.body.data);
        if (!driver.cleaningModes?.().some((mode) => mode.value === cleaningMode)) return reply(res, 400, `Mode de nettoyage inconnu : ${req.body.data}.`);
    }
    log.info(SCOPE, `${robot.name}: ${action}${cleaningMode !== undefined ? ` (mode ${cleaningMode})` : ""}`);
    await driver.run(action, { cleaningMode });
    const status = await driver.status();
    observeVacuumLater(robot, status);
    return res.status(200).json(status);
});

/** POST /:id/command {method, params}: a raw miIO command, for the commands Helix does not know. */
const command = withRobot(async (robot, req, res) => {
    const method = req.body?.method;
    if (typeof method !== "string" || !method) return reply(res, 400, "Indiquez la méthode miIO à appeler.");
    log.info(SCOPE, `${robot.name}: raw command ${method}`);
    const result = await vacuumClient(String(robot._id), robot).call(method, req.body?.params ?? []);
    return res.status(200).json({ result });
});

/** Live map: the same file is downloaded again at most this often. */
const LIVE_MAP_MAX_AGE = 20 * 1000;

/**
 * GET /:id/map[?live=true]: the current map, downloaded from the Xiaomi cloud
 * (session needed). `live`, for the map shown while the robot cleans: the last
 * map is given again until the robot uploads another one (at most 20 s).
 */
const map = withRobot(async (robot, req, res) => {
    const id = String(robot._id);
    cloud(); // Signed in to the Xiaomi account? Checked before asking the robot.
    const driver = await driverOf(robot);
    const live = req.query.live === "true";
    const result = await robotMap(driver, () => vacuumClient(id, robot).id, { cacheKey: id, maxAge: live ? LIVE_MAP_MAX_AGE : 0 });
    if (!result) return reply(res, 404, "Le robot n’a pas encore de carte.");
    return res.status(200).json(result);
}, "Impossible de lire la carte du robot.");

/**
 * POST /:id/cloud-token {did, updateAddress?}: takes the token (and, if asked,
 * the address) of the robot from the Xiaomi account Helix is signed in to.
 */
const tokenFromCloud = withRobot(async (robot, req, res) => {
    const did = String(req.body?.did ?? "");
    if (!did) return reply(res, 400, "Choisissez le robot du compte Xiaomi.");
    const device = (await cloudDevices()).find((d) => d.did === did);
    if (!device) return reply(res, 404, "Ce robot n’apparaît pas dans le compte Xiaomi connecté.");
    if (!device.token || !/^[0-9a-f]{32}$/i.test(device.token)) return reply(res, 409, "Xiaomi ne donne pas de jeton pour cet appareil.");
    if (robot.token === device.token && (!req.body?.updateAddress || !device.localip || robot.ip === device.localip)) {
        return res.status(200).json({ ip: robot.ip, model: device.model, name: device.name, unchanged: true });
    }
    // Like an edit: the previous configuration can be restored.
    await ConfigurationHistory.record(Roborock, String(robot._id), ConfigurationHistory.snapshotOf(robot));
    robot.token = device.token;
    if (req.body?.updateAddress && device.localip) robot.ip = device.localip;
    await robot.save();
    log.info(SCOPE, `${robot.name}: token taken from the Xiaomi account${req.body?.updateAddress && device.localip ? ", address updated" : ""}`);
    return res.status(200).json({ ip: robot.ip, model: device.model, name: device.name });
});

export default { info, capabilities, state, stateValue, control, command, map, tokenFromCloud };
