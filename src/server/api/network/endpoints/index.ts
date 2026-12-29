import Endpoint from "../../../data/models/network/Endpoint"
import * as Actions from "./actions";
import CRUDRouting from "../../../lib/api/CRUDRouting";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Endpoint>(Endpoint)), { tag: "Network endpoints" });

router.post('/:id/wake', describe(Actions.wake, { summary: "Wake the endpoint up (Wake-on-LAN magic packet)" }));
router.post('/:id/shutdown', describe(Actions.shutdown, {
    summary: "Turn the endpoint off through its shutdown service (GET /status, then POST /shutdown, Bearer token if saved)",
    responses: {
        "200": { description: "The service accepted the shutdown" },
        "400": { description: "No address or no shutdown port in the endpoint" },
        "404": { description: "Endpoint not found" },
        "502": { description: "The service refused (token, error)" },
        "503": { description: "The service does not answer GET /status" },
        "504": { description: "POST /shutdown was not answered" },
    },
}));
router.get('/:id/alive', describe(Actions.isAlive, {
    summary: "Ping the endpoint",
    responses: { "200": { description: "`true` if the endpoint answers", schema: { type: "boolean" } }, "404": { description: "Endpoint not found" } },
}));

export default router;
