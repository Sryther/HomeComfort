import CRONManager from "../../CRONManager";
import {NextFunction, Response} from "express";
import _ from "lodash";

import Scene from "../../../../data/models/scene/Scene";
import Action from "../../../../data/models/action/Action";
import {HelixRequest} from "../add-properties-to-request";
import { notFound, sendError } from "../../errors";

const schedulesAndScenesInterceptor = async (req: HelixRequest, res: Response, next: NextFunction) => {
    try {
        // The `/schedule` endpoints manage Schedule documents directly (their body
        // carries an explicit `action` payload). Do NOT rewrite those requests into
        // a device-action replay, otherwise the schedule would point back at itself.
        if (/^\/api\/(schedule|xiaomi\/cloud|notifications)(\/|$|\?)/.test(req.originalUrl)) {
            return next();
        }

        const params = Object.assign({}, req.body);
        delete params.cronExpression;

        if (req.body.cronExpression) {
            const schedule = await CRONManager.addJob(
                req.deviceType,
                req.deviceId,
                req.body.cronExpression,
                req.body.description,
                req.originalUrl,
                req.method,
                params
            );

            return res.status(200).send(schedule);
        } else if (req.body.sceneId) {
            const scene = await Scene.findById(req.body.sceneId);

            if (scene) {
                if (_.isNil(scene.actions)) {
                    scene.actions = [];
                }

                delete params.sceneId;

                let nextOrder = scene.actions.length;
                if (params.order) {
                    nextOrder = params.order;
                    delete params.order;
                }

                let deviceId = "";
                const matcherDeviceId = req.originalUrl.match("[0-9a-fA-F]{24}");
                if (matcherDeviceId !== null && matcherDeviceId.length > 0) {
                    deviceId = matcherDeviceId[0];
                }

                const action = new Action({
                    deviceId: deviceId,
                    deviceType: "",
                    httpVerb: req.method,
                    route: req.originalUrl,
                    order: nextOrder
                });

                if (params.description) {
                    action.description = params.description;
                    delete params.description;
                }

                action.args = params;

                scene.actions.push(action);

                await scene.save();

                return res.status(200).send(scene);
            } else {
                return notFound(res, "Scène introuvable.");
            }
        }

        next();
    } catch (error: any) {
        return sendError(res, req.body?.cronExpression ? "CRON" : "SCENE", error,
            req.body?.cronExpression ? "Impossible de programmer cette action." : "Impossible d’ajouter cette action à la scène.");
    }
};

export default schedulesAndScenesInterceptor;
