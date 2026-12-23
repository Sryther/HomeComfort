import CRUDRouting from "../../../lib/api/CRUDRouting";
import ActionsAPI from "./Actions";
import ViewSonic from "../../../data/models/video-projector/viewsonic/ViewSonic";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof ViewSonic>(ViewSonic)), { tag: "Video projectors - ViewSonic" });

router.post("/:id/power-on", describe(ActionsAPI.on, { summary: "Power the projector on" }));
router.post("/:id/power-off", describe(ActionsAPI.off, { summary: "Power the projector off" }));
router.get("/:id/state", describe(ActionsAPI.state, { summary: "Read the power state of the projector (serial port)" }));

export default router;
