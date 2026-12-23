import { useCallback, useEffect, useState } from "react";

import ApiClient from "../api-client";
import { onResourceUpdated } from "../ui/resource-editor/resourceEvents";

export type DeviceKind = "air" | "light" | "computer" | "screen" | "projector" | "vacuum";

/** A device of the home, whatever its type. */
export interface HomeDevice {
    kind: DeviceKind;
    id: string;
    name: string;
    /** Empty when the device has no room. */
    room: string;
    /** The device as returned by the API. */
    data: Record<string, any>;
    /** Hue lights: their bridge. */
    bridgeId?: string;
}

export interface Room {
    /** Empty for the devices without a room. */
    name: string;
    label: string;
    devices: HomeDevice[];
}

export const NO_ROOM_LABEL = "Sans pièce";

/** Order of the device types inside a room. */
const KIND_ORDER: DeviceKind[] = ["air", "light", "projector", "screen", "computer", "vacuum"];

const SOURCES: Array<{ kind: DeviceKind; path: string }> = [
    { kind: "air", path: "/air/daikin" },
    { kind: "computer", path: "/network/endpoints" },
    { kind: "screen", path: "/projection-screen/lumene" },
    { kind: "projector", path: "/video-projector/viewsonic" },
    { kind: "vacuum", path: "/cleaning/roborocks/devices" },
];

const asArray = (data: any): any[] => (Array.isArray(data) ? data : []);

const toDevice = (kind: DeviceKind, data: any, bridgeId?: string): HomeDevice => ({
    kind,
    id: data._id,
    name: data.name || "Sans nom",
    room: String(data.room ?? "").trim(),
    data,
    bridgeId,
});

/** Loads every device; a type that cannot be loaded is left out (and reported). */
async function loadDevices(): Promise<{ devices: HomeDevice[]; failures: number }> {
    const api = ApiClient.getInstance();
    let failures = 0;
    const safely = async <T,>(load: () => Promise<T>, fallback: T): Promise<T> => {
        try {
            return await load();
        } catch {
            failures++;
            return fallback;
        }
    };

    const lists = await Promise.all(SOURCES.map(({ kind, path }) =>
        safely(async () => asArray((await api.get(path)).data).map((item) => toDevice(kind, item)), [] as HomeDevice[])));

    const bridges = await safely(async () => asArray((await api.get("/light/hue/bridge")).data), [] as any[]);
    const lights = await Promise.all(bridges.map((bridge) =>
        safely(async () => asArray((await api.get(`/light/hue/bridge/${bridge._id}/light`)).data).map((light) => toDevice("light", light, bridge._id)), [] as HomeDevice[])));

    return { devices: [...lists.flat(), ...lights.flat()], failures };
}

/** Groups the devices by room, rooms sorted by name, "Sans pièce" last. */
export function groupByRoom(devices: HomeDevice[]): Room[] {
    const rooms = new Map<string, HomeDevice[]>();
    for (const device of devices) {
        const key = device.room.toLocaleLowerCase("fr");
        if (!rooms.has(key)) rooms.set(key, []);
        rooms.get(key)!.push(device);
    }
    const byKind = (a: HomeDevice, b: HomeDevice) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name, "fr");

    return [...rooms.values()]
        .map((list) => ({ name: list[0].room, label: list[0].room || NO_ROOM_LABEL, devices: list.sort(byKind) }))
        .sort((a, b) => (a.name === "" ? 1 : b.name === "" ? -1 : a.name.localeCompare(b.name, "fr", { sensitivity: "base" })));
}

/** The devices and routines of the home, reloaded when one of them is changed. */
export function useHomeData() {
    const [devices, setDevices] = useState<HomeDevice[]>([]);
    const [scenes, setScenes] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [failures, setFailures] = useState(0);

    const load = useCallback(async () => {
        const [result, sceneList] = await Promise.all([
            loadDevices(),
            ApiClient.getInstance().get("/scene").then((r) => asArray(r.data)).catch(() => null),
        ]);
        setDevices(result.devices);
        setScenes(sceneList ?? []);
        setFailures(result.failures + (sceneList === null ? 1 : 0));
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        return onResourceUpdated(() => { load(); });
    }, [load]);

    return { devices, scenes, loading, failures, reload: load };
}
