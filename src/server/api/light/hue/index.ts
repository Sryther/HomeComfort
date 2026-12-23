import * as express from "express";
import Bridge from "../../../data/models/light/hue/Bridge";
import * as Actions from "./actions";
import CRUDRouting from "../../../lib/api/CRUDRouting";
import { describe, describeRouter } from "../../../lib/api/openapi";

const bridgeRouter = describeRouter(express.Router(), { tag: "Lights - Hue bridges" });
bridgeRouter.get('/discover', describe(Actions.discoverBridge, {
    summary: "Discover the Hue bridges on the network, pair with them and import their lights",
    description: "Press the Link button of the bridge before calling this route.",
    responses: {
        "201": { description: "Discovered bridges and their lights" },
        "204": { description: "No bridge found" },
        "409": { description: "Errors while pairing (e.g. Link button not pressed)" },
    },
}));
bridgeRouter.get('/:id/configuration', describe(Actions.getBridgeConfiguration, {
    summary: "Read the configuration of a bridge",
}));

const lightRouter = describeRouter(express.Router({mergeParams: true}), { tag: "Lights - Hue lights" });
lightRouter.get("/", describe(Actions.getLights, { summary: "List the lights of a bridge" }));
lightRouter.get("/:id", describe(Actions.getLight, { summary: "Get a light" }));
lightRouter.get("/:id/state", describe(Actions.getLightState, { summary: "Read the state of a light" }));
lightRouter.post("/:id/state", describe(Actions.setLightState, {
    summary: "Change the state of a light (power, brightness, color)",
    body: {
        type: "object",
        properties: {
            power: { type: "string", enum: ["on", "off"] },
            brightness: { type: "integer", minimum: 0, maximum: 100 },
            color: {
                type: "object",
                properties: { hue: { type: "number" }, saturation: { type: "number" }, brightness: { type: "number" } },
            },
        },
    },
}));

bridgeRouter.use('/:idBridge/light', lightRouter);

CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Bridge>(Bridge), bridgeRouter);
const mainRouter = express.Router();

mainRouter.use('/bridge', bridgeRouter);

export default mainRouter;
