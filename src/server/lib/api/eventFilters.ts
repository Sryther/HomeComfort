import DaikinAirConditioner from "../../data/models/air/daikin/AirConditionner";
import Roborock from "../../data/models/cleaning/roborock/Roborock";
import Light from "../../data/models/light/hue/Light";
import Endpoint from "../../data/models/network/Endpoint";
import Lumene from "../../data/models/projection-screen/lumene/Lumene";
import ViewSonic from "../../data/models/video-projector/viewsonic/ViewSonic";
import EpsonProjector from "../../data/models/video-projector/epson/Epson";

/** The models of the devices that have a room. */
export const DEVICE_MODELS = [DaikinAirConditioner, Roborock, Light, Endpoint, Lumene, ViewSonic, EpsonProjector] as const;

const route = (pattern: string) => ({ route: { $regex: pattern } });
const OBJECT_ID = "[0-9a-fA-F]{24}";
/** The devices' own addresses: /api/<path>/<id>. */
const DEVICE_RESOURCE = `^/api/(air/daikin|cleaning/roborocks/devices|light/hue/bridge(/${OBJECT_ID}/light)?|network/endpoints|projection-screen/lumene|video-projector/(viewsonic|epson))`;

/**
 * Kinds of action of the history, as MongoDB filters on the events (route,
 * verb, arguments). An event can be of one kind only: the routines and the
 * schedules first, then the configuration, then what is done to a device.
 */
export const EVENT_CATEGORIES: Record<string, { label: string; filter: Record<string, unknown> }> = {
    routines: { label: "Routines", filter: route("^/api/scene(/|$)") },
    schedules: { label: "Programmes", filter: route("^/api/schedule(/|$)") },
    configuration: {
        label: "Configuration des équipements",
        filter: {
            $or: [
                { ...route(`${DEVICE_RESOURCE}(/${OBJECT_ID})?/?$`), httpVerb: { $in: ["POST", "PUT", "PATCH", "DELETE"] } },
                route("/history/[^/]+/restore$"),
                route(`/trash/${OBJECT_ID}(/restore)?$`),
                route("/cloud-token$"),
                route("^/api/(light/hue/bridge/discover|rooms)"),
            ],
        },
    },
    power: {
        label: "Allumer ou éteindre",
        filter: {
            $or: [
                route("/(power-on|power-off|wake|shutdown)$"),
                { ...route("/(set-values|state)$"), "args.power": { $exists: true } },
            ],
        },
    },
    settings: {
        label: "Réglages (température, luminosité, entrée…)",
        filter: {
            $or: [
                { ...route("/(set-values|state)$"), "args.power": { $exists: false } },
                route("/(powerful|leds|source|mute)$"),
            ],
        },
    },
    screen: { label: "Toile (monter, descendre)", filter: route("^/api/projection-screen/lumene/[^/]+/(up|down|stop|position)") },
    cleaning: { label: "Nettoyage", filter: route("^/api/cleaning/roborocks/devices/[^/]+/(capabilities|command)") },
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The events about these devices: by `deviceId`, or by an identifier of their route. */
const aboutDevices = (ids: string[]) => ({
    $or: [{ deviceId: { $in: ids } }, { route: { $regex: `/(${ids.map(escape).join("|")})(/|$)` } }],
});

/**
 * The MongoDB filter for the history's filters: `device` (identifier),
 * `room` (name; the devices in it), `category` (EVENT_CATEGORIES key).
 * Null when nothing can match (a room without devices).
 */
export async function eventFilter({ device, room, category }: { device?: string; room?: string; category?: string }): Promise<Record<string, unknown>[] | null> {
    const filters: Record<string, unknown>[] = [];
    if (device) filters.push(aboutDevices([device]));
    if (room) {
        const lists = await Promise.all(DEVICE_MODELS.map((model: any) => model.find({ room }, { _id: 1 }).lean()));
        const ids = lists.flat().map((d: any) => String(d._id));
        if (ids.length === 0) return null;
        filters.push(aboutDevices(ids));
    }
    if (category) {
        const order = Object.keys(EVENT_CATEGORIES);
        const index = order.indexOf(category);
        filters.push(EVENT_CATEGORIES[category].filter);
        // The kinds before it take their events first.
        for (const before of order.slice(0, index)) filters.push({ $nor: [EVENT_CATEGORIES[before].filter] });
    }
    return filters;
}
