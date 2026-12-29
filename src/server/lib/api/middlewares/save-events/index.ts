import {NextFunction, Response} from "express";
import moment from "moment";

import Event from "../../../../data/models/event/Event";
import {HelixRequest} from "../add-properties-to-request";
import _ from "lodash";
import { sendError } from "../../errors";

/** Never written to the history: identifiers, codes and tokens. */
const SECRET_FIELDS = ["password", "passwd", "code", "token", "ticket", "ssecurity", "serviceToken", "user", "clientKey"];

/** Requests that are not recorded at all: the sign-in to the Xiaomi account, the notification subscriptions. */
const isPrivateRequest = (path: string) => /^\/api\/(xiaomi\/cloud|notifications)(\/|$)/.test(path);

/** Also any field named like a secret (e.g. `shutdownToken`). */
const SECRET_NAME = /(token|password|secret)$/i;

const withoutSecrets = (body: any) => _.omitBy(Object.assign({}, body), (_value, key) => SECRET_FIELDS.includes(key) || SECRET_NAME.test(key));

const saveEventsInterceptor = async (req: HelixRequest, res: Response, next: NextFunction) => {
    try {
        // Managing the history itself (e.g. clearing it) is not recorded in it.
        const isHistoryRequest = req.path === "/api/event" || req.path.startsWith("/api/event/");
        if (req.method === "GET" || isHistoryRequest || isPrivateRequest(req.path) || (!_.isNil(req.header("helix")) && req.header("helix") === "self")) {
            next();
            return;
        }

        await Event.create({
            deviceId: req.deviceId,
            deviceType: req.deviceType,
            httpVerb: req.method,
            route: req.originalUrl,
            args: withoutSecrets(req.body),
            date: moment().valueOf()
        });

        next();
    } catch (error: any) {
        return sendError(res, "HISTORY", error, "Impossible d’enregistrer l’action dans l’historique.");
    }
};

export default saveEventsInterceptor;
