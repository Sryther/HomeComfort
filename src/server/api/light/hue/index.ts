import * as express from "express";
import Bridge from "../../../data/models/light/hue/Bridge";
import Light from "../../../data/models/light/hue/Light";
import * as Actions from "./actions";
import CRUDRouting from "../../../lib/api/CRUDRouting";
import { describe, describeRouter } from "../../../lib/api/openapi";
import { withDeleted } from "../../../lib/api/softDelete";

const bridgeRouter = describeRouter(express.Router(), { tag: "Lights - Hue bridges" });
bridgeRouter.get('/discover', describe(Actions.discoverBridge, {
    summary: "Discover the Hue bridges on the network, pair with them and import their lights",
    description: "Press the Link button of the bridge before calling this route. The bridges are looked for on the local network (mDNS), then through the Philips service; `ip` pairs the bridge at that address.",
    query: [{ name: "ip", description: "IPv4 address of the bridge, when it is not found" }],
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
const lightCrud = new CRUDRouting.CRUDRouter<typeof Light>(Light, { scope: (req) => ({ bridge: req.params.idBridge }) });
const lightHandlers = lightCrud.handlers();
lightRouter.get("/schema", lightHandlers.schema);
CRUDRouting.addTrashRoutes(lightCrud, lightRouter);
lightRouter.get("/", describe(Actions.getLights, { summary: "List the lights of a bridge" }));
lightRouter.get("/:id", describe(Actions.getLight, { summary: "Get a light" }));
lightRouter.put("/:id", lightHandlers.update);
lightRouter.delete("/:id", lightHandlers.remove);
lightRouter.get("/:id/history", lightHandlers.history);
lightRouter.post("/:id/history/:versionId/restore", lightHandlers.restore);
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

CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Bridge>(Bridge, {
    // Its lights go with it.
    onPurged: async (bridge) => { await Light.deleteMany(withDeleted({ bridge: bridge._id })); },
}), bridgeRouter);
const mainRouter = express.Router();

mainRouter.use('/bridge', bridgeRouter);

export default mainRouter;
