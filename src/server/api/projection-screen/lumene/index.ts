import CRUDRouting from "../../../lib/api/CRUDRouting";
import ActionsAPI from "./Actions";
import Lumene from "../../../data/models/projection-screen/lumene/Lumene";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Lumene>(Lumene)), { tag: "Projection screens - Lumene" });

const positionAnswer = { "200": { description: "The estimated position (see GET /:id/position)" }, "404": { description: "No such screen" } };
router.post("/:id/up", describe(ActionsAPI.up, { summary: "Raise the screen", responses: positionAnswer }));
router.post("/:id/down", describe(ActionsAPI.down, { summary: "Lower the screen", responses: positionAnswer }));
router.post("/:id/stop", describe(ActionsAPI.stop, { summary: "Stop the screen", responses: positionAnswer }));
router.get("/:id/position", describe(ActionsAPI.position, {
    summary: "Estimated position of the screen",
    description: "The screen does not report its position: Helix estimates it from the last command it sent (up, down, stop) and the travel time of the screen (`travelTime`, 30 s by default). `{ position (0 rolled up, 100 down, null unknown), moving (\"down\", \"up\" or null), state (\"up\", \"down\", \"partial\", \"moving\", \"unknown\"), until?, lastCommand?, lastCommandAt?, travelTime, estimated: true }`. A command given with the screen's own remote is not seen.",
    responses: { "200": { description: "The estimated position" }, "404": { description: "No such screen" } },
}));

export default router;
