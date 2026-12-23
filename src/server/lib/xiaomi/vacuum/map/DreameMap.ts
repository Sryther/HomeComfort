import crypto from "node:crypto";
import zlib from "node:zlib";

import { encodePng } from "./png";

/**
 * Maps of the robots made by Dreame (dreame.vacuum.*, and Xiaomi robots such
 * as the X20 Max): the robot uploads them to the Xiaomi cloud, as text:
 * base64url of a zlib-compressed binary map (AES-encrypted on some models).
 *
 * Binary map: a 27-byte header (little-endian int16), then one byte per pixel
 * (rows from the bottom), then JSON (room names, path, virtual walls…).
 *   0 map id · 4 frame type ("I" = 73: full map) · 5 robot x, y, angle
 *   11 charger x, y, angle · 17 pixel size (mm) · 19 width · 21 height
 *   23 left · 25 top (mm)
 * Pixel: room id in the 6 high bits (1 to 61), else 0 outside, 1 floor, 2 wall.
 * The "rism" map of the JSON (room map) has the room id in the 7 low bits and
 * the wall flag in the high bit.
 * Format as documented by the vacuum-map-parser-dreame package (Apache-2.0).
 */

const HEADER_SIZE = 27;
const FULL_FRAME = 73; // "I"
const MAX_SIZE = 32 * 1024 * 1024;

/** AES IVs of the models whose maps are encrypted. */
const IVS: { [model: string]: string } = {
    "dreame.vacuum.p2114a": "6PFiLPYMHLylp7RR",
    "dreame.vacuum.p2114o": "6PFiLPYMHLylp7RR",
    "dreame.vacuum.p2140o": "8qnS9dqgT3CppGe1",
    "dreame.vacuum.p2140p": "8qnS9dqgT3CppGe1",
    "dreame.vacuum.p2149o": "RNO4p35b2QKaovHC",
    "dreame.vacuum.r2209": "qFKhvoAqRFTPfKN6",
    "dreame.vacuum.r2211o": "dndRQ3z8ACjDdDMo",
    "dreame.vacuum.r2216o": "4sCv3Q2BtbWVBIB2",
    "dreame.vacuum.r2235": "NRwnBj5FsNPgBNbT",
    "dreame.vacuum.r2254": "wRy05fYLQJMRH6Mj",
};

export class EncryptedMapError extends Error {
    constructor(model: string) {
        super(`The maps of ${model} are encrypted with a key Helix does not know.`);
        this.name = "EncryptedMapError";
    }
}

export interface Point { x: number; y: number }

interface Frame {
    mapId: number;
    robot: Point & { angle: number };
    charger: Point & { angle: number };
    pixelSize: number;
    width: number;
    height: number;
    left: number;
    top: number;
    pixels: Buffer;
    data: any;
}

/**
 * The map as a scene, for the app to draw (in 3D): a grid of cells, rows from
 * the top (north), cropped to what is known; positions in cells.
 */
export interface MapScene {
    width: number;
    height: number;
    /** Size of a cell, in mm. */
    cellSize: number;
    /**
     * One byte per cell, base64, rows from the top: 0 outside, 1 to 61 room id,
     * 254 floor outside the rooms, 255 wall or obstacle.
     */
    cells: string;
    rooms: Array<{ id: number; name: string; x: number; y: number; area: number }>;
    /** Lines of the path of the last cleaning, as [x, y, x, y…]. */
    path: number[][];
    /** Angle in degrees, clockwise from the east, on the drawn map. */
    robot?: { x: number; y: number; angle: number };
    charger?: { x: number; y: number; angle: number };
}

export interface RenderedMap {
    /** PNG, base64 (flat view). */
    image: string;
    width: number;
    height: number;
    /** Positions in % of the image, from its top left corner. */
    rooms: Array<{ id: number; name: string; x: number; y: number }>;
    robot?: { x: number; y: number };
    charger?: { x: number; y: number };
    mapId: number;
    scene: MapScene;
}

/** The binary map from the text uploaded by the robot. */
export function unpackMap(text: string, model: string, key?: string): Buffer {
    const raw = Buffer.from(text.trim().replace(/_/g, "/").replace(/-/g, "+"), "base64");
    const inflate = (data: Buffer) => zlib.inflateSync(data, { maxOutputLength: MAX_SIZE });
    if (key) {
        const iv = IVS[model];
        if (iv) {
            const aesKey = Buffer.from(crypto.createHash("sha256").update(key).digest("hex").slice(0, 32), "utf8");
            const decipher = crypto.createDecipheriv("aes-256-cbc", aesKey, Buffer.from(iv, "utf8"));
            decipher.setAutoPadding(false);
            return inflate(Buffer.concat([decipher.update(raw), decipher.final()]));
        }
        try {
            return inflate(raw);
        } catch {
            throw new EncryptedMapError(model);
        }
    }
    return inflate(raw);
}

/** Downloads a file uploaded by the robot to the cloud, by its object name. */
export type ObjectDownload = (objectName: string) => Promise<Buffer>;

/** Most saved maps read from one list (a robot keeps a few, one per floor). */
const MAX_SAVED_MAPS = 4;

/** An object name may carry its AES key: "name,key". */
function splitObjectName(value: string): { objectName: string; key?: string } {
    const [objectName, key] = String(value).trim().split(",");
    return { objectName, ...(key ? { key } : {}) };
}

/**
 * The binary map from the file downloaded from the cloud: the text of one map,
 * or a JSON list of saved maps (`mapstr`, `curr_id`). In that list, a map is
 * either inline (`map`), or, on recent robots (`"server": 1`, X20 Max), a file
 * of its own in the cloud (`rismobj`, else `mapobj`) that `download` fetches.
 * `saved` tells that the map is a saved one, whose pixels are coded otherwise.
 */
export async function mapFromFile(file: Buffer, model: string, key?: string, download?: ObjectDownload): Promise<{ raw: Buffer; saved: boolean }> {
    const text = file.toString("utf8").trim();
    if (!text.startsWith("{")) return { raw: unpackMap(text, model, key), saved: false };

    const list = JSON.parse(text);
    const entries: any[] = (Array.isArray(list.mapstr) ? list.mapstr : []).filter((entry: any) => entry && typeof entry === "object");
    const currentId = list.curr_id === undefined || list.curr_id === null ? undefined : String(list.curr_id);
    const isCurrent = (map: Buffer) => map.length >= 2 && String(map.readInt16LE(0)) === currentId;

    // The entry of the current map first, when it says its id.
    const idOf = (entry: any) => [entry.id, entry.mapid, entry.map_id, entry.mapId].find((id) => id !== undefined && id !== null);
    const ordered = [...entries].sort((a, b) => Number(String(idOf(b)) === currentId) - Number(String(idOf(a)) === currentId));

    const maps: Buffer[] = [];
    const failures: string[] = [];
    for (const entry of ordered) {
        try {
            if (typeof entry.map === "string" && entry.map.trim() !== "") {
                maps.push(unpackMap(entry.map, model, key));
            } else {
                const name = [entry.rismobj, entry.mapobj].find((value) => typeof value === "string" && value.trim() !== "");
                if (!name || !download || maps.length >= MAX_SAVED_MAPS) continue;
                const object = splitObjectName(name);
                maps.push(unpackMap((await download(object.objectName)).toString("utf8"), model, object.key ?? key));
            }
        } catch (e: any) {
            if (e instanceof EncryptedMapError) throw e;
            failures.push(e?.message ?? String(e));
        }
        if (currentId !== undefined && maps.length > 0 && isCurrent(maps[maps.length - 1])) break;
    }

    const current = maps.find(isCurrent) ?? maps[0];
    if (!current) {
        if (typeof list.map === "string" && list.map.trim() !== "") return { raw: unpackMap(list.map, model, key), saved: false };
        const fields = [...new Set(entries.flatMap((entry) => Object.keys(entry)))].join(", ") || "none";
        const top = Object.keys(list).join(", ") || "none: empty file";
        throw new Error(failures.length
            ? `None of the ${entries.length} saved maps could be read: ${failures[0]}`
            : `The map list has no map (${entries.length} entries, fields: ${fields}; file: ${top}).`);
    }
    return { raw: current, saved: true };
}

function parseFrame(raw: Buffer): Frame {
    if (raw.length < HEADER_SIZE) throw new Error("The map is too short.");
    const pixelSize = raw.readInt16LE(17) || 50;
    const width = raw.readInt16LE(19);
    const height = raw.readInt16LE(21);
    const end = HEADER_SIZE + width * height;
    if (raw[4] !== FULL_FRAME) throw new Error("Partial map frame: wait for the next full map.");
    if (width <= 0 || height <= 0 || raw.length < end) throw new Error("The map image is incomplete.");
    const tail = raw.subarray(end).toString("utf8").replace(/\0+$/, "").trim();
    let data: any = {};
    try {
        data = tail ? JSON.parse(tail) : {};
    } catch { /* the pixels are enough */ }
    // The JSON can give the positions and the origin more precisely.
    const pair = (value: any) => Array.isArray(value) && value.length > 1 && value.every((v: any) => Number.isFinite(Number(v))) ? value.map(Number) : undefined;
    const robot = pair(data.robot), charger = pair(data.charger), origin = pair(data.origin);
    return {
        mapId: raw.readInt16LE(0),
        robot: { x: robot?.[0] ?? raw.readInt16LE(5), y: robot?.[1] ?? raw.readInt16LE(7), angle: raw.readInt16LE(9) },
        charger: { x: charger?.[0] ?? raw.readInt16LE(11), y: charger?.[1] ?? raw.readInt16LE(13), angle: raw.readInt16LE(15) },
        pixelSize,
        width,
        height,
        left: Math.round((origin?.[0] ?? raw.readInt16LE(23)) / pixelSize),
        top: Math.round((origin?.[1] ?? raw.readInt16LE(25)) / pixelSize),
        pixels: raw.subarray(HEADER_SIZE, end),
        data,
    };
}

// ---- Scene ----

export const CELL_OUTSIDE = 0;
export const CELL_FLOOR = 254;
export const CELL_WALL = 255;
const MARGIN = 3;

type PixelCoding = (px: number) => number;

/**
 * The ways a pixel is coded, according to the map and the robot:
 * - live: room id in the 6 high bits, else 1 floor, 2 wall in the 2 low bits;
 * - saved: room id in the 6 low bits, wall flag in the high bit (bit 6: carpet);
 * - v3 (recent robots): room id in the 5 low bits (31: floor without room),
 *   wall in bits 5 and 6 (3: edge of the room), bit 7: carpet.
 */
export const PIXEL_CODINGS: { [name: string]: PixelCoding } = {
    live: (px) => {
        const room = px >> 2;
        if (room > 0 && room < 62) return room;
        return (px & 3) === 2 ? CELL_WALL : (px & 3) === 1 ? CELL_FLOOR : CELL_OUTSIDE;
    },
    saved: (px) => {
        const room = px & 0x3f;
        if (px >> 7) return CELL_WALL;
        if (room > 0 && room < 62) return room;
        return room ? CELL_FLOOR : CELL_OUTSIDE;
    },
    v3: (px) => {
        const room = px & 0x1f;
        if (room === 0) return CELL_OUTSIDE;
        const wall = (px >> 5) & 3;
        if (wall === 3) return room === 31 ? CELL_WALL : room;
        if (room === 31) return wall ? CELL_WALL : CELL_FLOOR;
        return wall ? CELL_WALL : room;
    },
};

/**
 * The coding of the pixels of a frame. Nothing in the map says it: the one
 * whose rooms match the room list of the map (seg_inf) wins; without a list,
 * the usual one for this kind of map.
 */
export function pixelCodingOf(pixels: Buffer, roomIds: string[], saved: boolean): string {
    const order = saved ? ["v3", "saved", "live"] : ["live", "saved", "v3"];
    if (roomIds.length === 0) {
        if (!saved) return "live";
        // v3 has a lot of "floor without room" (31 in the low bits).
        let known = 0, floor31 = 0;
        for (const px of pixels) {
            if (px === 0) continue;
            known++;
            if ((px & 0x1f) === 31) floor31++;
        }
        return known > 0 && floor31 / known > 0.05 ? "v3" : "saved";
    }
    const expected = new Set(roomIds.map(String));
    let best = order[0], bestScore = -Infinity;
    for (const name of order) {
        const counts = new Map<number, number>();
        const coding = PIXEL_CODINGS[name];
        for (const px of pixels) {
            const cell = coding(px);
            if (cell >= 1 && cell <= 61) counts.set(cell, (counts.get(cell) ?? 0) + 1);
        }
        const found = [...counts.entries()].filter(([, n]) => n > 20).map(([id]) => String(id));
        const score = found.filter((id) => expected.has(id)).length - 0.5 * found.filter((id) => !expected.has(id)).length;
        if (score > bestScore) { best = name; bestScore = score; }
    }
    return best;
}

/** Decodes a binary map into a scene: cells, rooms, path, robot and charger. */
export function sceneOf(raw: Buffer, model: string, key?: string, saved = false): { scene: MapScene; mapId: number } {
    const frame = parseFrame(raw);
    const coding = PIXEL_CODINGS[pixelCodingOf(frame.pixels, Object.keys(frame.data.seg_inf ?? {}), saved)];
    const base = (x: number, y: number) => coding(frame.pixels[x + frame.width * y]);
    let cellAt = base;

    // The room map, when the robot gives one, has the walls and the rooms.
    if (frame.data.rism && frame.data.ris === 2) {
        try {
            const rism = parseFrame(unpackMap(String(frame.data.rism), model, key));
            if (rism.width === frame.width && rism.height === frame.height) {
                cellAt = (x, y) => {
                    const px = rism.pixels[x + rism.width * y];
                    if (px >> 7) return CELL_WALL;
                    if (px & 0x7f) return px & 0x7f;
                    return base(x, y);
                };
                if (rism.data.seg_inf && !frame.data.seg_inf) frame.data.seg_inf = rism.data.seg_inf;
            }
        } catch { /* the plain map is enough */ }
    }

    const names: { [id: string]: string } = {};
    for (const [id, info] of Object.entries<any>(frame.data.seg_inf ?? {})) {
        if (info?.name) names[id] = Buffer.from(String(info.name), "base64").toString("utf8");
    }

    // Path: "S x,y" starts a line, "L dx,dy" goes on from the last point (mm).
    const lines: Point[][] = [];
    if (typeof frame.data.tr === "string") {
        let position = { x: 0, y: 0 };
        for (const match of frame.data.tr.matchAll(/([SL])(-?\d+),(-?\d+)/g)) {
            const [, op, a, b] = match;
            position = op === "S" ? { x: Number(a), y: Number(b) } : { x: position.x + Number(a), y: position.y + Number(b) };
            if (op === "S" || lines.length === 0) lines.push([]);
            lines[lines.length - 1].push(position);
        }
    }

    return sceneFromGrid({
        mapId: frame.mapId,
        width: frame.width,
        height: frame.height,
        pixelSize: frame.pixelSize,
        left: frame.left,
        top: frame.top,
        cellAt,
        names,
        lines,
        robot: frame.robot,
        charger: frame.charger.x !== 0 || frame.charger.y !== 0 ? frame.charger : undefined,
    });
}

/** A grid of cells to turn into a scene. */
export interface Grid {
    mapId: number;
    /** Size in cells; row 0 is the bottom (south) one. */
    width: number;
    height: number;
    /** Size of a cell, in mm. */
    pixelSize: number;
    /** Position of the cell (0, 0), in cells. */
    left: number;
    top: number;
    /** 0 outside, 1 to 61 room id, CELL_FLOOR, CELL_WALL. */
    cellAt: (x: number, y: number) => number;
    names: { [id: string]: string };
    /** Path of the last cleaning, in mm. */
    lines: Point[][];
    /** Positions in mm; angle in degrees, counterclockwise. */
    robot?: Point & { angle: number };
    charger?: Point & { angle: number };
}

/** The scene of a grid: cropped to what is known, rows from the top. */
export function sceneFromGrid(grid: Grid): { scene: MapScene; mapId: number } {
    // Bounding box of what is known, to crop the empty borders.
    let minX = grid.width, minY = grid.height, maxX = -1, maxY = -1;
    for (let y = 0; y < grid.height; y++) {
        for (let x = 0; x < grid.width; x++) {
            if (grid.cellAt(x, y) !== CELL_OUTSIDE) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) throw new Error("The map is empty.");
    minX = Math.max(0, minX - MARGIN); minY = Math.max(0, minY - MARGIN);
    maxX = Math.min(grid.width - 1, maxX + MARGIN); maxY = Math.min(grid.height - 1, maxY + MARGIN);
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;

    // Rows from the top: the map's rows go up from the bottom.
    const cells = Buffer.alloc(width * height);
    const sums = new Map<number, { x: number; y: number; n: number }>();
    for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
            const cell = grid.cellAt(minX + col, maxY - row);
            cells[row * width + col] = cell;
            if (cell >= 1 && cell <= 61) {
                const sum = sums.get(cell) ?? { x: 0, y: 0, n: 0 };
                sum.x += col + 0.5; sum.y += row + 0.5; sum.n++;
                sums.set(cell, sum);
            }
        }
    }

    // Position in mm → cell of the scene.
    const toCell = (p: Point) => ({
        x: p.x / grid.pixelSize - grid.left - minX + 0.5,
        y: maxY - (p.y / grid.pixelSize - grid.top) + 0.5,
    });
    const round = (v: number) => Math.round(v * 100) / 100;
    const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;

    const names = grid.names;
    const rooms = [...sums.entries()]
        .filter(([, sum]) => sum.n > 20)
        .map(([id, sum]) => {
            // The center of the room, or its cell nearest to it (L-shaped rooms).
            let x = sum.x / sum.n, y = sum.y / sum.n;
            if (cells[Math.floor(y) * width + Math.floor(x)] !== id) {
                let best = Infinity;
                for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
                    if (cells[row * width + col] !== id) continue;
                    const d = (col + 0.5 - x) ** 2 + (row + 0.5 - y) ** 2;
                    if (d < best) { best = d; x = col + 0.5; y = row + 0.5; }
                }
            }
            return { id, name: names[id] || `Pièce ${id}`, x: round(x), y: round(y),
                area: Math.round(sum.n * grid.pixelSize * grid.pixelSize / 1e5) / 10 };
        })
        .sort((a, b) => a.id - b.id);

    const path = grid.lines.map((line) => line.flatMap((point) => {
        const cell = toCell(point);
        return [round(cell.x), round(cell.y)];
    }));

    // Angles: counterclockwise on the map, whose y axis is flipped here.
    const place = (p: Point & { angle: number }) => {
        const cell = toCell(p);
        return inside(cell) ? { x: round(cell.x), y: round(cell.y), angle: p.angle ? -p.angle : 0 } : undefined;
    };

    return {
        mapId: grid.mapId,
        scene: {
            width,
            height,
            cellSize: grid.pixelSize,
            cells: cells.toString("base64"),
            rooms,
            path: path.filter((line) => line.length >= 4),
            robot: grid.robot && place(grid.robot),
            charger: grid.charger && place(grid.charger),
        },
    };
}

// ---- Flat image ----

type Rgba = [number, number, number, number];
const FLOOR: Rgba = [64, 84, 110, 255];
const WALL: Rgba = [205, 216, 230, 255];
const PATH: Rgba = [255, 255, 255, 150];
const ROOMS: Rgba[] = [
    [86, 160, 211, 255], [120, 186, 120, 255], [229, 170, 90, 255], [180, 130, 200, 255],
    [214, 120, 130, 255], [90, 190, 180, 255], [200, 190, 100, 255], [140, 150, 220, 255],
];
const CHARGER: Rgba = [76, 175, 80, 255];
const ROBOT: Rgba = [255, 255, 255, 255];
const ROBOT_INSIDE: Rgba = [41, 182, 246, 255];
const SCALE = 3;

/** Decodes a binary map: the scene, and a flat PNG image of it. */
export function renderMap(raw: Buffer, model: string, key?: string, saved = false): RenderedMap {
    const { scene, mapId } = sceneOf(raw, model, key, saved);
    return renderScene(scene, mapId);
}

/** A scene, with a flat PNG image of it. */
export function renderScene(scene: MapScene, mapId: number): RenderedMap {
    const cells = Buffer.from(scene.cells, "base64");
    const width = scene.width * SCALE;
    const height = scene.height * SCALE;
    const rgba = Buffer.alloc(width * height * 4);

    const put = (x: number, y: number, color: Rgba) => {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = (y * width + x) * 4;
        const alpha = color[3] / 255;
        for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(color[c] * alpha + rgba[i + c] * (1 - alpha));
        rgba[i + 3] = Math.max(rgba[i + 3], color[3]);
    };

    for (let row = 0; row < scene.height; row++) {
        for (let col = 0; col < scene.width; col++) {
            const cell = cells[row * scene.width + col];
            if (cell === CELL_OUTSIDE) continue;
            const color = cell === CELL_WALL ? WALL : cell === CELL_FLOOR ? FLOOR : ROOMS[(cell - 1) % ROOMS.length];
            for (let dy = 0; dy < SCALE; dy++) for (let dx = 0; dx < SCALE; dx++) put(col * SCALE + dx, row * SCALE + dy, color);
        }
    }

    for (const line of scene.path) {
        for (let i = 2; i < line.length; i += 2) {
            const [x0, y0, x1, y1] = [line[i - 2] * SCALE, line[i - 1] * SCALE, line[i] * SCALE, line[i + 1] * SCALE];
            const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
            for (let s = 0; s <= steps; s++) put(x0 + (x1 - x0) * s / steps, y0 + (y1 - y0) * s / steps, PATH);
        }
    }

    const disc = (center: Point, radius: number, color: Rgba) => {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy <= radius * radius) put(center.x + dx, center.y + dy, color);
        }
    };
    const scaled = (p: Point) => ({ x: p.x * SCALE, y: p.y * SCALE });
    const percent = (p: Point) => ({ x: Math.round(p.x / scene.width * 1000) / 10, y: Math.round(p.y / scene.height * 1000) / 10 });

    if (scene.charger) disc(scaled(scene.charger), 2 * SCALE, CHARGER);
    if (scene.robot) {
        disc(scaled(scene.robot), 2 * SCALE + 1, ROBOT);
        disc(scaled(scene.robot), 2 * SCALE - 1, ROBOT_INSIDE);
    }

    return {
        image: encodePng(width, height, rgba).toString("base64"),
        width,
        height,
        rooms: scene.rooms.map((room) => ({ id: room.id, name: room.name, ...percent(room) })),
        robot: scene.robot && percent(scene.robot),
        charger: scene.charger && percent(scene.charger),
        mapId,
        scene,
    };
}
