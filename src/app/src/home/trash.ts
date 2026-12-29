import { useCallback, useEffect, useState } from "react";

import ApiClient from "../api-client";
import ResourceApiClient from "../api-client/clients/ResourceApiClient";
import { onResourceUpdated } from "../ui/resource-editor/resourceEvents";
import { DeviceKind, HomeDevice, SOURCES, toDevice } from "./homeDevices";

/** A device in the trash: it can be restored, or deleted for good. */
export interface TrashedDevice extends HomeDevice {
    /** When it was put in the trash. */
    deletedAt: string;
    /** The API address of its list, without the leading "/" (e.g. "air/daikin"). */
    resourcePath: string;
    /** A Hue bridge: its lights are in the trash with it. */
    isBridge?: boolean;
}

const asArray = (data: any): any[] => (Array.isArray(data) ? data : []);

const trashed = (kind: DeviceKind, data: any, resourcePath: string, extra: Partial<TrashedDevice> = {}): TrashedDevice => ({
    ...toDevice(kind, data, extra.bridgeId, `/${resourcePath}`),
    deletedAt: String(data.deletedAt ?? ""),
    resourcePath,
    ...extra,
});

/** Every device in the trash, most recently deleted first. A list that cannot be read is left out. */
export async function loadTrash(): Promise<TrashedDevice[]> {
    const client = ResourceApiClient.getInstance();
    const read = async (path: string) => asArray((await client.trash(path).catch(() => ({ data: [] }))).data);

    const lists = await Promise.all(SOURCES.map(async ({ kind, path }) => {
        const resourcePath = path.replace(/^\//, "");
        return (await read(resourcePath)).map((item) => trashed(kind, item, resourcePath));
    }));
    const bridges = (await read("light/hue/bridge")).map((bridge) =>
        trashed("light", { ...bridge, name: bridge.name ? `Pont Hue ${bridge.name}` : "Pont Hue" }, "light/hue/bridge", { isBridge: true }));
    // The lights put in the trash one by one (those of a bridge in the trash are not listed: they come back with it).
    const liveBridges = asArray((await ApiClient.getInstance().get("/light/hue/bridge").catch(() => ({ data: [] }))).data);
    const lights = await Promise.all(liveBridges.map(async (bridge) => {
        const resourcePath = `light/hue/bridge/${bridge._id}/light`;
        return (await read(resourcePath)).map((light) => trashed("light", light, resourcePath, { bridgeId: bridge._id }));
    }));

    return [...lists.flat(), ...bridges, ...lights.flat()]
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/** The trash, reloaded when a device is changed (deleted, restored…). */
export function useTrash() {
    const [devices, setDevices] = useState<TrashedDevice[]>([]);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setDevices(await loadTrash());
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        return onResourceUpdated(() => { load(); });
    }, [load]);

    return { devices, loading, reload: load };
}
