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
    /** The API address of the device's list (e.g. /video-projector/epson): the brand, for the types with several. */
    path?: string;
}

export interface Room {
    /** Empty for the devices without a room. */
    name: string;
    label: string;
    devices: HomeDevice[];
}

export const NO_ROOM_LABEL = "Sans pièce";

/**
 * The order chosen for the home page (kept by the server, the same on every
 * screen): what is not listed comes after, in the default order.
 */
export interface HomeOrder {
    /** Room names; "" for the devices without a room. */
    rooms: string[];
    /** Keys of the devices (see deviceKey). */
    devices: string[];
}

export const EMPTY_ORDER: HomeOrder = { rooms: [], devices: [] };

/** Key of a device in the order: its type and id. */
export const deviceKey = (device: Pick<HomeDevice, "kind" | "id">) => `${device.kind}:${device.id}`;

const roomKey = (name: string) => name.trim().toLocaleLowerCase("fr");

/** Order of the device types inside a room. */
const KIND_ORDER: DeviceKind[] = ["air", "light", "projector", "screen", "computer", "vacuum"];

export const SOURCES: Array<{ kind: DeviceKind; path: string }> = [
    { kind: "air", path: "/air/daikin" },
    { kind: "computer", path: "/network/endpoints" },
    { kind: "screen", path: "/projection-screen/lumene" },
    { kind: "projector", path: "/video-projector/viewsonic" },
    { kind: "projector", path: "/video-projector/epson" },
    { kind: "vacuum", path: "/cleaning/roborocks/devices" },
];

const asArray = (data: any): any[] => (Array.isArray(data) ? data : []);

export const toDevice = (kind: DeviceKind, data: any, bridgeId?: string, path?: string): HomeDevice => ({
    kind,
    id: data._id,
    name: data.name || "Sans nom",
    room: String(data.room ?? "").trim(),
    data,
    bridgeId,
    path,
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
        safely(async () => asArray((await api.get(path)).data).map((item) => toDevice(kind, item, undefined, path)), [] as HomeDevice[])));

    const bridges = await safely(async () => asArray((await api.get("/light/hue/bridge")).data), [] as any[]);
    const lights = await Promise.all(bridges.map((bridge) =>
        safely(async () => asArray((await api.get(`/light/hue/bridge/${bridge._id}/light`)).data).map((light) => toDevice("light", light, bridge._id)), [] as HomeDevice[])));

    return { devices: [...lists.flat(), ...lights.flat()], failures };
}

/**
 * Groups the devices by room, in the order chosen; then the other rooms by
 * name, "Sans pièce" last. In a room: the devices in the order chosen, then
 * the others by type and name.
 */
export function groupByRoom(devices: HomeDevice[], order: HomeOrder = EMPTY_ORDER): Room[] {
    const rooms = new Map<string, HomeDevice[]>();
    for (const device of devices) {
        const key = roomKey(device.room);
        if (!rooms.has(key)) rooms.set(key, []);
        rooms.get(key)!.push(device);
    }
    const rank = <T,>(list: T[]) => {
        const ranks = new Map(list.map((item, i) => [item, i] as const));
        return (item: T) => ranks.get(item) ?? Number.MAX_SAFE_INTEGER;
    };
    const deviceRank = rank(order.devices);
    const roomRank = rank(order.rooms.map(roomKey));
    const byDevice = (a: HomeDevice, b: HomeDevice) =>
        deviceRank(deviceKey(a)) - deviceRank(deviceKey(b))
        || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name, "fr");
    const byName = (a: string, b: string) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "fr", { sensitivity: "base" }));

    return [...rooms.values()]
        .map((list) => ({ name: list[0].room, label: list[0].room || NO_ROOM_LABEL, devices: list.sort(byDevice) }))
        .sort((a, b) => roomRank(roomKey(a.name)) - roomRank(roomKey(b.name)) || byName(a.name, b.name));
}

/** Saves the order of the home page (empty lists: back to the default order). */
export async function saveHomeOrder(order: HomeOrder): Promise<HomeOrder> {
    const saved = (await ApiClient.getInstance().put("/rooms/order", order)).data;
    return { rooms: asArray(saved?.rooms), devices: asArray(saved?.devices) };
}

/** The devices and routines of the home, reloaded when one of them is changed. */
export function useHomeData() {
    const [devices, setDevices] = useState<HomeDevice[]>([]);
    const [scenes, setScenes] = useState<any[]>([]);
    const [order, setOrder] = useState<HomeOrder>(EMPTY_ORDER);
    const [loading, setLoading] = useState(true);
    const [failures, setFailures] = useState(0);

    const load = useCallback(async () => {
        const [result, sceneList, savedOrder] = await Promise.all([
            loadDevices(),
            ApiClient.getInstance().get("/scene").then((r) => asArray(r.data)).catch(() => null),
            // Without it, the default order.
            ApiClient.getInstance().get("/rooms/order").then((r) => ({ rooms: asArray(r.data?.rooms), devices: asArray(r.data?.devices) })).catch(() => null),
        ]);
        setDevices(result.devices);
        if (savedOrder) setOrder(savedOrder);
        setScenes(sceneList ?? []);
        setFailures(result.failures + (sceneList === null ? 1 : 0));
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        return onResourceUpdated(() => { load(); });
    }, [load]);

    return { devices, scenes, order, setOrder, loading, failures, reload: load };
}
