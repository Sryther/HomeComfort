import CRUDRouting from "../../lib/api/CRUDRouting";
import Scene from "../../data/models/scene/Scene";
import {NextFunction, Request, Response} from "express";
import CRONManager from "../../lib/api/CRONManager";
import _ from "lodash";
import { describe, describeRouter } from "../../lib/api/openapi";
import { notFound, sendError } from "../../lib/api/errors";

const SCOPE = "SCENE";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Scene>(Scene)), { tag: "Scenes" });

router.post("/:id", describe(async (req: Request, res: Response, next: NextFunction) => {
    const sceneId = req.params.id;
    try {
        const scene = await Scene.findById(sceneId);
        if (scene) {
            return res.status(200).send(await CRONManager.runScene(scene));
        }
        return notFound(res, "Scène introuvable.");
    } catch (error: any) {
        return sendError(res, SCOPE, error, "Impossible de lancer cette scène.");
    }
}, {
    summary: "Run every action of the scene",
    responses: {
        "200": {
            description: "Scene run: number of actions, actions done, and the description of the actions that failed",
            schema: { type: "object", properties: { total: { type: "integer" }, done: { type: "integer" }, failed: { type: "array", items: { type: "string" } } } },
        },
        "404": { description: "Scene not found" },
    },
}));

router.delete("/:id/action/:actionId", describe(async (req: Request, res: Response, next: NextFunction) => {
    const sceneId = req.params.id;
    try {
        const scene = await Scene.findById(sceneId);
        if (scene) {
            let backupOrder: number;
            scene.actions = scene.actions.filter(action => {
                if (action._id === req.params.actionId) {
                    if (!_.isNil(action.order)) {
                        backupOrder = action.order;
                    }
                    return false;
                }
                return true;
            });

            // @ts-ignore
            if (_.isNil(backupOrder)) {
                return notFound(res, "Cette action n’est pas dans la scène.");
            }

            scene.actions = scene.actions.map(action => {
                if (action.order && action.order > backupOrder) {
                    action.order--;
                }
                return action;
            });
            await scene.save();

            return res.sendStatus(200);
        }
        return notFound(res, "Scène introuvable.");
    } catch (error: any) {
        return sendError(res, SCOPE, error, "Impossible de retirer cette action de la scène.");
    }
}, {
    summary: "Remove an action from the scene",
    params: { actionId: "Identifier of the action (UUID)" },
    responses: { "200": { description: "Action removed" }, "404": { description: "Scene or action not found" } },
}));

export default router;
