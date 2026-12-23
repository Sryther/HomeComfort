import CRUDRouting from "../../../lib/api/CRUDRouting";
import ActionsAPI from "./Actions";
import AirConditionner from "../../../data/models/air/daikin/AirConditionner";
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof AirConditionner>(AirConditionner));

describeRouter(router, { tag: "Air conditioning - Daikin" });

const acValues = {
    type: "object",
    description: "Values to apply; omitted values are left unchanged.",
    properties: {
        power: { type: "boolean" },
        mode: { type: "string", enum: ["AUTO", "AUTO1", "AUTO2", "DEHUMDID", "COLD", "HOT", "FAN"] },
        specialMode: { type: "string", enum: ["STREAMER", "POWERFUL", "ECONO"] },
        targetTemperature: { type: "number", example: 21 },
        targetHumidity: { oneOf: [{ type: "number" }, { type: "string" }] },
        fanRate: { type: "string", enum: ["AUTO", "SILENCE", "LEVEL_1", "LEVEL_2", "LEVEL_3", "LEVEL_4", "LEVEL_5"] },
        fanDirection: { type: "string", enum: ["STOP", "VERTICAL", "HORIZONTAL", "VERTICAL_AND_HORIZONTAL"] },
        cronExpression: { type: "string", description: "Schedule the change instead of applying it now." },
    },
};

router.post("/discover", describe(ActionsAPI.discover, {
    summary: "Discover Daikin air conditioners on the local network",
    body: { type: "object", required: ["numberOfDevices"], properties: { numberOfDevices: { type: "integer", minimum: 1 } } },
    responses: { "200": { description: "Discovered devices" }, "400": { description: "`numberOfDevices` is missing" } },
}));
router.get("/:id/information", describe(ActionsAPI.getInformation, {
    summary: "Read the state of an air conditioner (basic info, control, sensors, model, power consumption)",
    responses: { "200": { description: "Device information" }, "404": { description: "Air conditioner not found" } },
}));
describe(ActionsAPI.setValues, {
    summary: "Change the settings of an air conditioner (power, mode, temperature, fan…)",
    body: acValues,
    responses: {
        "200": { description: "Values applied" },
        "202": { description: "Change scheduled (`cronExpression` given)" },
        "400": { description: "No values given" },
        "404": { description: "Air conditioner not found" },
    },
});
router.put("/:id/set-values", ActionsAPI.setValues);
router.post("/:id/set-values", ActionsAPI.setValues);
router.post("/:id/leds", describe(ActionsAPI.enableLEDs, {
    summary: "Turn the LEDs of the Wi-Fi adapter on or off",
    body: {
        type: "object",
        required: ["enabled"],
        properties: { enabled: { type: "boolean" }, cronExpression: { type: "string", description: "Schedule the change instead of applying it now." } },
    },
}));

export default router;
