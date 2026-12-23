import zlib from "node:zlib";

import { cloud, cloudDevices } from "../../cloud/session";
import RRMapParser from "../../service/RRMapParser";
import { MapSource, VacuumDriver } from "../types";
import { mapFromFile, renderMap, renderScene, RenderedMap } from "./DreameMap";
import { decryptJsonMap, isJsonMapEnvelope, jsonMapScene } from "./XiaomiJsonMap";

export { EncryptedMapError } from "./DreameMap";
export { UndecryptableMapError } from "./XiaomiJsonMap";

/** The robot is not in the Xiaomi account Helix is signed in to. */
export class RobotNotInAccountError extends Error {
    constructor() {
        super("This robot is not in the Xiaomi account.");
        this.name = "RobotNotInAccountError";
    }
}

export type RobotMap =
    | ({ format: "image"; updatedAt: string } & RenderedMap)
    /** Roborock robots: the parsed map, as the first version of the API gave it. */
    | { format: "roborock"; updatedAt: string; map: unknown };

export interface MapOptions {
    /** Key of the robot, for the last map downloaded. */
    cacheKey?: string;
    /**
     * Gives the last map downloaded again if the robot has not uploaded
     * another one and it is not older than this (in ms): for the live map,
     * asked every few seconds while the robot cleans.
     */
    maxAge?: number;
}

const lastMaps = new Map<string, { version: string; at: number; map: RobotMap }>();

/**
 * The current map of a robot: the robot gives the name of the file it
 * uploaded to the Xiaomi cloud, which Helix downloads with its session.
 * `did` is the id of the robot in the cloud (its miIO device id).
 */
export async function robotMap(driver: VacuumDriver, did: () => string | undefined, options: MapOptions = {}): Promise<RobotMap | undefined> {
    if (!driver.mapSource) return undefined;
    cloud(); // signed in?
    const source = await driver.mapSource();
    if (!source) return undefined;

    const version = source.format === "dreame" && source.version ? source.version : source.objectName;
    const last = options.cacheKey ? lastMaps.get(options.cacheKey) : undefined;
    if (last && options.maxAge && last.version === version && Date.now() - last.at < options.maxAge) return last.map;
    const map = await downloadMap(driver, did, source);
    if (options.cacheKey) lastMaps.set(options.cacheKey, { version, at: Date.now(), map });
    return map;
}

async function downloadMap(driver: VacuumDriver, did: () => string | undefined, source: MapSource): Promise<RobotMap> {
    const id = did();
    const device = (await cloudDevices()).find((d) => d.did === id) ?? (await cloudDevices(true)).find((d) => d.did === id);
    if (!device) throw new RobotNotInAccountError();
    const updatedAt = new Date().toISOString();

    if (source.format === "dreame") {
        const pro = /^xiaomi\.vacuum\./.test(driver.model);
        const download = (objectName: string) => cloud().interimFile(device.country, objectName, pro);
        const file = await download(source.objectName);
        // Xiaomi robots (X20 Max): an encrypted JSON map, keyed by the robot's id.
        if (isJsonMapEnvelope(file)) {
            const { scene, mapId } = jsonMapScene(decryptJsonMap(file, driver.model, device.did));
            return { format: "image", updatedAt, ...renderScene(scene, mapId) };
        }
        const { raw, saved } = await mapFromFile(file, driver.model, source.key, download);
        return { format: "image", updatedAt, ...renderMap(raw, driver.model, source.key, saved) };
    }

    const answer = await cloud().request(device.country, "/home/getmapfileurl", { obj_name: source.objectName });
    const url = answer?.result?.url;
    if (!url) throw new Error(`No file for this map (code ${answer?.code}).`);
    const file = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!file.ok) throw new Error(`Map download failed (${file.status}).`);
    const map = RRMapParser.PARSE(zlib.gunzipSync(Buffer.from(await file.arrayBuffer())));
    return { format: "roborock", updatedAt, map };
}
