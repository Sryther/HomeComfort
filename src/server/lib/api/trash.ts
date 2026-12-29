import Bridge from "../../data/models/light/hue/Bridge";
import { DEVICE_MODELS } from "./eventFilters";
import { IN_TRASH } from "./softDelete";

const OBJECT_ID = /[0-9a-fA-F]{24}/g;

/**
 * The device in the trash an action is about (its `deviceId`, or an identifier
 * of its route: a light of a bridge in the trash too), or null. The routines
 * and the schedules leave such actions out instead of failing: they come back
 * with the device, if it is restored.
 */
export async function trashedDeviceOf(action: { route?: string; deviceId?: unknown }): Promise<{ id: string; name?: string } | null> {
    const ids = [...new Set([...(String(action.route ?? "").match(OBJECT_ID) ?? []), ...(action.deviceId ? [String(action.deviceId)] : [])])]
        .filter((id) => /^[0-9a-fA-F]{24}$/.test(id));
    if (ids.length === 0) return null;
    for (const model of [...DEVICE_MODELS, Bridge] as any[]) {
        const device = await model.findOne({ _id: { $in: ids }, ...IN_TRASH }, { name: 1 }).lean();
        if (device) return { id: String(device._id), name: device.name };
    }
    return null;
}
