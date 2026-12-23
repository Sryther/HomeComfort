import CRUDRouting from "../../../lib/api/CRUDRouting";
import Map from "../../../data/models/layouts/Map";
import { describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Map>(Map)), { tag: "Layouts - Maps" });

export default router;
