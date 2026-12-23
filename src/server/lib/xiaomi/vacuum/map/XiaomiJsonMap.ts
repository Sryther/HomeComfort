import crypto from "node:crypto";
import zlib from "node:zlib";

import { CELL_FLOOR, CELL_OUTSIDE, CELL_WALL, MapScene, sceneFromGrid } from "./DreameMap";

/**
 * Maps of the Xiaomi-branded robots (xiaomi.vacuum.*, such as the X20 Max,
 * xiaomi.vacuum.d109gl): not Dreame's binary frames, but an envelope
 *
 *     {"version": 2, "data": "<base64 AES-128-CBC ciphertext>"}
 *
 * holding a zlib-compressed JSON document: the grid (`map_data`, one byte per
 * cell: 0 nothing, 255 line between two rooms, else the room id), the rooms (`room_attrs`), the
 * position of the robot and of its dock, and the path of the cleaning.
 *
 * The key is no secret: the robot's Mi Home plugin derives it from the model
 * and the device id. Format and derivation as reverse engineered by the
 * voska/xiaomi-vacuum project (MIT):
 *
 *     MODEL_KEY = model.slice(-16)
 *     IV        = "ABCDEF1234123412"
 *     KEY       = MD5(AES-CBC(MODEL_KEY + deviceId, key MODEL_KEY, IV, PKCS7))
 */

const IV = Buffer.from("ABCDEF1234123412", "utf8");
const MAX_SIZE = 32 * 1024 * 1024;
const GRID_EMPTY = 0;
const GRID_WALL = 255;
/** Highest room id a scene can hold (see MapScene.cells). */
const MAX_ROOM = 61;

export class UndecryptableMapError extends Error {
    constructor(model: string, reason: string) {
        super(`The map of ${model} could not be decrypted (${reason}).`);
        this.name = "UndecryptableMapError";
    }
}

/** Whether a downloaded file is such an envelope. */
export function isJsonMapEnvelope(file: Buffer): boolean {
    try {
        const envelope = JSON.parse(file.toString("utf8"));
        return !!envelope && typeof envelope === "object" && typeof envelope.data === "string" && "version" in envelope;
    } catch {
        return false;
    }
}

/** The AES-128 key of the maps of a robot. */
export function jsonMapKey(model: string, deviceId: string): Buffer {
    const modelKey = Buffer.from(model.slice(-16), "utf8");
    if (modelKey.length !== 16) throw new UndecryptableMapError(model, "model name too short");
    const cipher = crypto.createCipheriv("aes-128-cbc", modelKey, IV);
    const encrypted = Buffer.concat([cipher.update(Buffer.concat([modelKey, Buffer.from(String(deviceId), "utf8")])), cipher.final()]);
    return crypto.createHash("md5").update(encrypted).digest();
}

/** The map document of an envelope. */
export function decryptJsonMap(file: Buffer, model: string, deviceId: string): any {
    const envelope = JSON.parse(file.toString("utf8"));
    const data = Buffer.from(String(envelope.data).trim().replace(/_/g, "/").replace(/-/g, "+"), "base64");
    if (data.length === 0 || data.length % 16 !== 0) throw new UndecryptableMapError(model, "truncated data");
    let plain: Buffer;
    try {
        const decipher = crypto.createDecipheriv("aes-128-cbc", jsonMapKey(model, deviceId), IV);
        decipher.setAutoPadding(false);
        plain = Buffer.concat([decipher.update(data), decipher.final()]);
        const pad = plain[plain.length - 1];
        if (pad > 0 && pad <= 16) plain = plain.subarray(0, plain.length - pad);
        return JSON.parse(zlib.inflateSync(plain, { maxOutputLength: MAX_SIZE }).toString("utf8"));
    } catch (e: any) {
        if (e instanceof UndecryptableMapError) throw e;
        throw new UndecryptableMapError(model, "wrong key or unknown format");
    }
}

const num = (value: unknown): number | undefined => {
    const n = Number(value);
    return value !== null && value !== undefined && value !== "" && Number.isFinite(n) ? n : undefined;
};

/** How far (in cells) a boundary is given to the rooms around it. */
const BOUNDARY_REACH = 3;

/**
 * The "walls" of these maps (255) are the lines between the rooms, not walls:
 * each one is given to the nearest room, as if the rooms touched. A line that
 * no room reaches is dropped.
 */
export function fillBoundaries(cells: Uint8Array, width: number, height: number) {
    let front: number[] = [];
    for (let i = 0; i < cells.length; i++) if (cells[i] === CELL_WALL) front.push(i);
    for (let pass = 0; pass < BOUNDARY_REACH && front.length > 0; pass++) {
        const given: Array<[number, number]> = [];
        const left: number[] = [];
        for (const i of front) {
            const x = i % width, y = (i - x) / width;
            // The room most present around the cell (the 4 sides count double).
            const votes = new Map<number, number>();
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue;
                const n = cells[(y + dy) * width + x + dx];
                if (n !== CELL_OUTSIDE && n !== CELL_WALL) votes.set(n, (votes.get(n) ?? 0) + (dx && dy ? 1 : 2));
            }
            let best = 0, room = -1;
            for (const [n, count] of votes) if (count > best || (count === best && n < room)) { best = count; room = n; }
            if (room >= 0) given.push([i, room]); else left.push(i);
        }
        // All at once, so a room does not run along a line in one pass.
        for (const [i, room] of given) cells[i] = room;
        front = left;
    }
    for (const i of front) cells[i] = CELL_OUTSIDE;
}

/** The scene of a map document. */
export function jsonMapScene(doc: any): { scene: MapScene; mapId: number } {
    const width = num(doc?.width), height = num(doc?.height);
    if (!width || !height || typeof doc.map_data !== "string") throw new Error("The map is incomplete.");
    const grid = zlib.inflateSync(Buffer.from(doc.map_data, "base64"), { maxOutputLength: MAX_SIZE });
    if (grid.length < width * height) throw new Error("The map image is incomplete.");
    const resolution = num(doc.resolution) || 50;
    const originX = num(doc.origin_x) ?? 0, originY = num(doc.origin_y) ?? 0;

    // The rooms, renumbered from 1 when their ids do not fit in a cell.
    const ids = new Set<number>();
    const names = new Map<number, string>();
    for (const room of Array.isArray(doc.room_attrs) ? doc.room_attrs : []) {
        const id = num(room?.id);
        if (id === undefined) continue;
        ids.add(id);
        if (room.room_name) names.set(id, String(room.room_name));
    }
    for (const room of Array.isArray(doc.map_room_info) ? doc.map_room_info : []) {
        const id = num(room?.room_id);
        if (id !== undefined) ids.add(id);
    }
    const sorted = [...ids].filter((id) => id !== GRID_EMPTY && id !== GRID_WALL).sort((a, b) => a - b);
    const renumber = sorted.some((id) => id < 1 || id > MAX_ROOM);
    const cellOf = new Map<number, number>(sorted.slice(0, MAX_ROOM).map((id, i) => [id, renumber ? i + 1 : id]));
    const sceneNames: { [id: string]: string } = {};
    for (const [id, cell] of cellOf) sceneNames[cell] = names.get(id) ?? `Pièce ${id}`;

    const cells = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
        const value = grid[i];
        cells[i] = value === GRID_EMPTY ? CELL_OUTSIDE : value === GRID_WALL ? CELL_WALL : cellOf.get(value) ?? CELL_FLOOR;
    }
    fillBoundaries(cells, width, height);
    const cellAt = (x: number, y: number) => cells[y * width + x];

    // Positions in mm; the dock in cells.
    const angleOf = (...values: unknown[]) => values.map(num).find((v) => v !== undefined) ?? 0;
    const charger = doc.have_pile && num(doc.pile_x) !== undefined && num(doc.pile_y) !== undefined
        ? { x: num(doc.pile_x)! * resolution + originX, y: num(doc.pile_y)! * resolution + originY, angle: angleOf(doc.pile_angle, doc.pile_phi) }
        : undefined;
    const position = doc.position ?? {};
    const robot = num(position.x) !== undefined && num(position.y) !== undefined
        ? { x: num(position.x)!, y: num(position.y)!, angle: angleOf(position.angle, position.phi, position.a) }
        // Docked, the robot gives no position: it is on its dock.
        : charger && { ...charger };

    const points = Array.isArray(doc.paths?.points) ? doc.paths.points : [];
    const line = points.filter((p: any) => num(p?.x) !== undefined && num(p?.y) !== undefined).map((p: any) => ({ x: Number(p.x), y: Number(p.y) }));

    return sceneFromGrid({
        mapId: num(doc.map_id) ?? 0,
        width,
        height,
        pixelSize: resolution,
        left: originX / resolution,
        top: originY / resolution,
        cellAt,
        names: sceneNames,
        lines: line.length > 1 ? [line] : [],
        robot,
        charger,
    });
}
