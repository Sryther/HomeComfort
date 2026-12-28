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
        specialMode: { type: "string", enum: ["STREAMER", "POWERFUL", "ECONO"], description: "Special mode to turn on or off (with `specialModeActive`)." },
        specialModeActive: { type: "boolean", description: "Turn the special mode on (default) or off." },
        minutes: { type: "integer", minimum: 5, maximum: 60, description: "POWERFUL only: duration, 20 minutes by default." },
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
    summary: "Read the state of an air conditioner (basic info, control, sensors, model)",
    responses: { "200": { description: "Device information" }, "404": { description: "Air conditioner not found" } },
}));
router.get("/:id/consumption", describe(ActionsAPI.consumption, {
    summary: "Electricity used by an air conditioner, as its Wi-Fi adapter counts it (read at most every 10 minutes)",
    description: "`days`: the last 7 days, today last; `hours`: today and yesterday hour by hour, heating and cooling apart (recent adapters only); `months`: this year and the previous one, January first; `todayRuntime`: minutes of operation today. All in kWh; null when the adapter does not give it.",
    responses: { "200": { description: "`{ unit, days, todayRuntime, hours, months, readAt }`" }, "404": { description: "Air conditioner not found" }, "502": { description: "The unit does not answer" } },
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
router.post("/:id/powerful", describe(ActionsAPI.powerful, {
    summary: "Turn the powerful mode (fast heating or cooling for a limited time) on or off",
    description: "Uses the unit's POWERFUL special mode and turns it off after `minutes`; units that refuse it get the fan at its highest speed and a target temperature 3 °C further instead, then their previous settings back. Turns the unit on if it is off.",
    body: {
        type: "object",
        properties: {
            enabled: { type: "boolean", description: "false to stop it; true by default." },
            minutes: { type: "integer", minimum: 5, maximum: 60, description: "Duration, 20 minutes by default." },
        },
    },
    responses: { "200": { description: "State of the powerful mode: `{ active, method, startedAt, until }`" }, "404": { description: "Air conditioner not found" } },
}));
router.post("/:id/leds", describe(ActionsAPI.enableLEDs, {
    summary: "Turn the LED of the Wi-Fi adapter on or off (the lamps of the indoor unit cannot be reached by the local API)",
    body: {
        type: "object",
        required: ["enabled"],
        properties: { enabled: { type: "boolean" }, cronExpression: { type: "string", description: "Schedule the change instead of applying it now." } },
    },
}));

export default router;
