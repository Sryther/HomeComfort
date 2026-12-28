import {NextFunction, Request, Response} from "express";

import _ = require("lodash");
import { sendError } from "../../errors";

export type HelixRequest = Request & { deviceId?: string, deviceType?: string }

const addPropertiesToRequestInterceptor = async (req: HelixRequest, res: Response, next: NextFunction) => {
    try {
        let deviceId;
        if (!_.isNil(req.params.id)) {
            deviceId = req.params.id as string;
        } else {
            const matcherDeviceId = req.originalUrl.match("[0-9a-fA-F]{24}");
            if (matcherDeviceId !== null && matcherDeviceId.length > 0) {
                deviceId = matcherDeviceId[0];
            }
        }

        if (!_.isNil(deviceId)) {
            req.deviceId = deviceId;
        }

        next();
    } catch (error: any) {
        return sendError(res, "HTTP", error, "La requête n’a pas pu être lue.");
    }
};

export default addPropertiesToRequestInterceptor;
