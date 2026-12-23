import CRUDRouting from "../../../lib/api/CRUDRouting";
import ActionsAPI from "./Actions";
import Lumene from "../../../data/models/projection-screen/lumene/Lumene";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Lumene>(Lumene)), { tag: "Projection screens - Lumene" });

router.post("/:id/up", describe(ActionsAPI.up, { summary: "Raise the screen" }));
router.post("/:id/down", describe(ActionsAPI.down, { summary: "Lower the screen" }));
router.post("/:id/stop", describe(ActionsAPI.stop, { summary: "Stop the screen" }));

export default router;
