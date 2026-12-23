import CRUDRouting from "../../../lib/api/CRUDRouting";
import CompositionsCRUDRouter from "./CompositionsCRUD";
import { describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CompositionsCRUDRouter()), { tag: "Layouts - Compositions" });

export default router;
