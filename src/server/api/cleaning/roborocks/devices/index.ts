import Roborock from "../../../../data/models/cleaning/roborock/Roborock";
import CRUDRouting from "../../../../lib/api/CRUDRouting";
import { describe } from "../../../../lib/api/openapi";
import Actions from "./Actions";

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
            data: { description: "`fanSpeed`: the speed, one of the `fanSpeeds` values of the state. `start` (optional): the cleaning mode (vacuum, mop, both), one of the `cleaningModes` values of the state" },
            cronExpression: { type: "string", description: "Schedule the action instead of running it now." },
        },
    },
    responses: { "200": { description: "State of the robot after the action" }, "400": { description: "Missing or unknown fan speed, or unknown cleaning mode" }, ...errors },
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

router.get("/:id/map", describe(Actions.map, {
    summary: "Read the current map of the robot, through the Xiaomi cloud",
    description: "Needs a Xiaomi cloud session (see /api/xiaomi/cloud). MIoT robots made by Dreame (such as the X20 Max): `{ format: \"image\", image (PNG, base64), width, height, rooms, robot, charger }`, positions in % of the image. Roborock robots: `{ format: \"roborock\", map }`. With `?live=true` (map shown while the robot cleans), the last map is given again until the robot uploads another one, for 20 s at most.",
    responses: {
        "200": { description: "The map" },
        "401": { description: "Not signed in to the Xiaomi cloud" },
        "404": { description: "No map yet, or robot not in the Xiaomi account" },
        "501": { description: "Map format not supported (encrypted)" },
        "502": { description: "The robot refused the command" },
        "504": { description: "The robot did not answer" },
    },
}));
router.post("/:id/cloud-token", describe(Actions.tokenFromCloud, {
    summary: "Take the token of the robot from the Xiaomi account (signed in through /api/xiaomi/cloud)",
    body: {
        type: "object",
        required: ["did"],
        properties: {
            did: { type: "string", description: "Id of the device in the Xiaomi account (`GET /api/xiaomi/cloud/devices`)" },
            updateAddress: { type: "boolean", description: "Also take the IP address known by the Xiaomi account" },
        },
    },
    responses: { "200": { description: "`{ ip, model, name }` (the token is not given back)" }, "401": { description: "Not signed in" }, "404": { description: "Robot not found" } },
}));

export default router;
