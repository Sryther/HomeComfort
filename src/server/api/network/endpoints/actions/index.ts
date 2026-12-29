import wol from 'wol';
import ping from 'ping';
import {Request, Response, NextFunction} from "express";

import Endpoint from "../../../../data/models/network/Endpoint";
import { badRequest, notFound, sendError } from "../../../../lib/api/errors";
import { log } from "../../../../lib/logger";
import { shutDown } from "../../../../lib/network/shutdownService";

const SCOPE = "NETWORK";

/**
 * Sends a Wake-on-LAN (WoL) magic packet to a specified endpoint.
 *
 * This function retrieves an endpoint's details from the database based on the
 * `id` parameter in the incoming request. If the endpoint exists, it constructs
 * the appropriate broadcast address and port, depending on the endpoint's
 * configuration. A magic packet is then sent to the endpoint using its MAC address.
 *
 * If the operation is successful, the corresponding HTTP response is sent. Errors
 * occurring during the process or an invalid endpoint ID result in appropriate HTTP
 * error responses.
 *
 * @param {Request} req - The HTTP request object, containing the endpoint's ID as a parameter.
 * @param {Response} res - The HTTP response object, used to send back the result or error.
 * @param {NextFunction} next - The next middleware function in the Express.js request-response cycle.
 * @returns {Promise<Response>} A promise that resolves to the HTTP response object.
 */
const wake = async (req: Request, res: Response, next: NextFunction): Promise<Response> => {
    try {
        const endpoint = await Endpoint.findById(req.params.id);

        if (endpoint) {
            let address: String = "255.255.255.255"; // Broadcast address on a local network.
            if (endpoint.gateway6) {
                address = endpoint.gateway6;
            }
            if (endpoint.gateway4) {
                address = endpoint.gateway4;
            }

            let port = 7;
            if (endpoint.port) {
                port = endpoint.port
            }

            log.info(SCOPE, `Waking up ${endpoint.name ?? endpoint._id} with a magic packet using address ${address}, port ${port}.`);

            try {
                const result = await wol.wake(endpoint.mac, {address, port});
                return res.status(200).send(result);
            } catch (error: any) {
                return sendError(res, SCOPE, error, "Impossible d’envoyer le paquet de réveil.");
            }
        }
        return notFound(res, "Équipement réseau introuvable.");
    } catch (error: any) {
        return sendError(res, SCOPE, error, "Impossible de réveiller cet équipement.");
    }
};

/**
 * Middleware to check if a given endpoint is alive by performing a ping operation.
 *
 * This function retrieves an endpoint by its ID, determines its IP address
 * (prioritizing IPv6 if available, otherwise falling back to IPv4), and checks
 * the reachability of the endpoint using a ping operation.
 *
 * @param {Request} req - The HTTP request object, containing the `id` parameter which identifies the endpoint.
 * @param {Response} res - The HTTP response object used to send the result of the operation.
 * @param {NextFunction} next - A callback to pass control to the next middleware.
 * @returns {Promise<Response>} A response containing the result of the ping operation (`true` if alive, `false` otherwise),
 *                              or a status of 404 if the endpoint is not found, and 500 in case of server errors.
 *
 * @throws Will log the error to the console and return a 500 status if any server-side error occurs.
 */
const isAlive = async (req: Request, res: Response, next: NextFunction): Promise<Response> => {
    try {
        const endpoint = await Endpoint.findById(req.params.id);

        if (endpoint) {
            let address = "";
            if (endpoint.ip6) {
                address = endpoint.ip6;
            }
            if (endpoint.ip4) {
                address = endpoint.ip4;
            }

            const result = await ping.promise.probe(address);
            return res.status(200).send(result.alive);
        }
        return notFound(res, "Équipement réseau introuvable.");
    }
    catch(error: any) {
        return sendError(res, SCOPE, error, "Impossible de vérifier si cet équipement est allumé.");
    }
}

/**
 * Turns the endpoint off through its shutdown service: `GET /status` first, to
 * check that it listens (and accepts the token), then `POST /shutdown`, on the
 * IPv4 address (else IPv6) and the `shutdownPort` of the endpoint, with
 * `Authorization: Bearer <shutdownToken>` when a token is saved.
 */
const shutdown = async (req: Request, res: Response, next: NextFunction): Promise<Response> => {
    try {
        const endpoint = await Endpoint.findById(req.params.id);
        if (!endpoint) return notFound(res, "Équipement réseau introuvable.");

        const host = endpoint.ip4 || endpoint.ip6;
        if (!host) return badRequest(res, "Renseignez l’adresse IPv4 ou IPv6 de l’équipement pour pouvoir l’éteindre.");
        if (!endpoint.shutdownPort) return badRequest(res, "Renseignez le port du service d’arrêt dans l’équipement pour pouvoir l’éteindre.");

        log.info(SCOPE, `Shutting down ${endpoint.name ?? endpoint._id} through its shutdown service (port ${endpoint.shutdownPort}${endpoint.shutdownToken ? ", with a token" : ""}).`);
        await shutDown({ host, port: endpoint.shutdownPort, token: endpoint.shutdownToken || undefined });
        return res.status(200).json({ message: "Arrêt demandé." });
    } catch (error: any) {
        return sendError(res, SCOPE, error, "Impossible d’éteindre cet équipement.");
    }
};

export { wake, isAlive, shutdown };
