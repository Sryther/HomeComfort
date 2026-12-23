import * as miio from 'miio';
import {Request, Response, NextFunction} from "express";

import Roborock from "../../../../data/models/cleaning/roborock/Roborock";
import CapabilitiesApi from "./capabilities";
import MapApi from "./map";
import CRUDRouting from "../../../../lib/api/CRUDRouting";
import { describe } from "../../../../lib/api/openapi";

const router = CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Roborock>(Roborock));

router.get('/:id/info', describe(async (req: Request, res: Response, next: NextFunction) => {
    try {
        const roborock = await Roborock.findById(req.params.id);

        if (roborock) {
            const device = await miio.device({ address: roborock.ip, token: roborock.token });

            return res.status(200).json(device);
        }

        return res.sendStatus(404);
    } catch (e) {
        return res.status(500).send(e);
    }
}, { summary: "Connect to the robot and return its miIO device information" }));

router.get('/:id/capabilities', describe(CapabilitiesApi.getCapabilities, {
    summary: "List the actions supported by the robot",
}));
router.post('/:id/capabilities/control', describe(CapabilitiesApi.ControlApi.doAction, {
    summary: "Send an action to the robot (start, stop, pause, go to dock, spot cleaning, fan speed…)",
    body: {
        type: "object",
        required: ["action"],
        properties: {
            action: { type: "string", description: "miIO command, or device method when `advancedCommand` is true", example: "app_start" },
            data: { description: "Argument of the action (e.g. the fan speed)" },
            advancedCommand: { type: "boolean", description: "Call the device method named `action` instead of a raw miIO command" },
            cronExpression: { type: "string", description: "Schedule the action instead of running it now." },
        },
    },
    responses: { "200": { description: "Result of the action" }, "404": { description: "Robot or action not found" } },
}));
router.get('/:id/capabilities/state', describe(CapabilitiesApi.StateApi.getState, {
    summary: "Read the full state of the robot",
}));
router.get('/:id/capabilities/state/:data', describe(CapabilitiesApi.StateApi.getSpecificState, {
    summary: "Read one value of the robot state",
    params: { data: "Name of the state value (e.g. `batteryLevel`, `cleaning`, `fanSpeed`)" },
}));

router.get('/:id/map', describe(MapApi.getMap, {
    summary: "Download and parse the current cleaning map (through the Xiaomi cloud)",
    query: [
        { name: "username", description: "Xiaomi account username" },
        { name: "password", description: "Xiaomi account password" },
    ],
}));

export default router;
