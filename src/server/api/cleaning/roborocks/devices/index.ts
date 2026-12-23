import Roborock from "../../../../data/models/cleaning/roborock/Roborock";
import CRUDRouting from "../../../../lib/api/CRUDRouting";
import { describe } from "../../../../lib/api/openapi";
import Actions from "./Actions";
import MapApi from "./map";

const router = CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof Roborock>(Roborock));

const errors = {
    "404": { description: "Robot (or value) not found" },
    "501": { description: "Robot model not supported yet" },
    "502": { description: "The robot refused the command" },
    "504": { description: "The robot did not answer" },
};

router.get("/:id/info", describe(Actions.info, {
    summary: "Ask the robot about itself (miIO.info: model, firmware, network)",
    responses: { "200": { description: "Information given by the robot" }, ...errors },
}));
router.get("/:id/capabilities", describe(Actions.capabilities, {
    summary: "List the actions supported by the robot",
    responses: { "200": { description: "Names of the actions" }, ...errors },
}));
router.post("/:id/capabilities/control", describe(Actions.control, {
    summary: "Send an action to the robot (start, pause, resume, stop, dock, locate, fan speed)",
    description: "Works with the Roborock robots (miIO commands) and the MIoT robots such as the Xiaomi Robot Vacuum X20 Max. The names of the first version (`app_start`, `app_pause`, `app_stop`, `app_charge`) are still accepted.",
    body: {
        type: "object",
        required: ["action"],
        properties: {
            action: { type: "string", enum: ["start", "pause", "resume", "stop", "dock", "locate", "fanSpeed", "app_start", "app_pause", "app_stop", "app_charge"], example: "start" },
            data: { description: "`fanSpeed` only: the speed, one of the `fanSpeeds` values of the state" },
            cronExpression: { type: "string", description: "Schedule the action instead of running it now." },
        },
    },
    responses: { "200": { description: "State of the robot after the action" }, "400": { description: "Missing or unknown fan speed" }, ...errors },
}));
router.get("/:id/capabilities/state", describe(Actions.state, {
    summary: "Read the state of the robot",
    description: "`activity` (cleaning, paused, returning, charging, docked, idle, error, other), `label` (in French), `batteryLevel`, `fanSpeed` and `fanSpeeds`, `errorCode`/`errorLabel`, `resumable`, and `cleaning`/`charging` for the clients of the first version.",
    responses: { "200": { description: "State of the robot" }, ...errors },
}));
router.get("/:id/capabilities/state/:data", describe(Actions.stateValue, {
    summary: "Read one value of the robot state",
    params: { data: "Name of the state value (e.g. `batteryLevel`, `activity`, `fanSpeed`)" },
}));
router.post("/:id/command", describe(Actions.command, {
    summary: "Send a raw miIO command to the robot (advanced)",
    description: "For example `get_properties` with `[{\"did\":\"x\",\"siid\":2,\"piid\":2}]` on a MIoT robot, or `get_status` on a Roborock.",
    body: { type: "object", required: ["method"], properties: { method: { type: "string" }, params: { description: "Parameters, `[]` by default" } } },
    responses: { "200": { description: "`{ result }`: the answer of the robot" }, ...errors },
}));

router.get("/:id/map", describe(MapApi.getMap, {
    summary: "Download and parse the current cleaning map, through the Xiaomi cloud (Roborock robots only)",
    query: [
        { name: "username", description: "Xiaomi account username" },
        { name: "password", description: "Xiaomi account password" },
    ],
}));

export default router;
