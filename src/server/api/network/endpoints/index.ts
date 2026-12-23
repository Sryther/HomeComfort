import Endpoint from "../../../data/models/network/Endpoint"
import * as Actions from "./actions";
import CRUDRouting from "../../../lib/api/CRUDRouting";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Endpoint>(Endpoint)), { tag: "Network endpoints" });

router.post('/:id/wake', describe(Actions.wake, { summary: "Wake the endpoint up (Wake-on-LAN magic packet)" }));
router.get('/:id/alive', describe(Actions.isAlive, {
    summary: "Ping the endpoint",
    responses: { "200": { description: "`true` if the endpoint answers", schema: { type: "boolean" } }, "404": { description: "Endpoint not found" } },
}));

export default router;
