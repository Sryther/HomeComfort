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

interface Point { x: number; y: number }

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

export interface RenderedMap {
    /** PNG, base64. */
    image: string;
    width: number;
    height: number;
    /** Positions in % of the image, from its top left corner. */
    rooms: Array<{ id: number; name: string; x: number; y: number }>;
    robot?: { x: number; y: number };
    charger?: { x: number; y: number };
    mapId: number;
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

/**
 * The binary map from the file downloaded from the cloud: the text of one map,
 * or a JSON list of saved maps (`mapstr`, `curr_id`).
 */
export function mapFromFile(file: Buffer, model: string, key?: string): Buffer {
    const text = file.toString("utf8").trim();
    if (text.startsWith("{")) {
        const list = JSON.parse(text);
        const entries: any[] = Array.isArray(list.mapstr) ? list.mapstr : [];
        const maps = entries.filter((entry) => typeof entry?.map === "string").map((entry) => unpackMap(entry.map, model, key));
        const current = maps.find((map) => map.length >= 2 && String(map.readInt16LE(0)) === String(list.curr_id)) ?? maps[0];
        if (!current) throw new Error("The map file has no map.");
        return current;
    }
    return unpackMap(text, model, key);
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
    return {
        mapId: raw.readInt16LE(0),
        robot: { x: raw.readInt16LE(5), y: raw.readInt16LE(7), angle: raw.readInt16LE(9) },
        charger: { x: raw.readInt16LE(11), y: raw.readInt16LE(13), angle: raw.readInt16LE(15) },
        pixelSize,
        width,
        height,
        left: Math.round(raw.readInt16LE(23) / pixelSize),
        top: Math.round(raw.readInt16LE(25) / pixelSize),
        pixels: raw.subarray(HEADER_SIZE, end),
        data: tail ? JSON.parse(tail) : {},
    };
}

// ---- Rendering ----

type Rgba = [number, number, number, number];
const OUTSIDE: Rgba = [0, 0, 0, 0];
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
const MARGIN = 4;

/** Decodes a binary map and draws it: rooms, walls, path, charger and robot. */
export function renderMap(raw: Buffer, model: string, key?: string): RenderedMap {
    const frame = parseFrame(raw);
    let classes: (x: number, y: number) => { room?: number; kind: 0 | 1 | 2 };
    const base = (x: number, y: number) => {
        const px = frame.pixels[x + frame.width * y];
        const room = px >> 2;
        if (room > 0 && room < 62) return { room, kind: 1 as const };
        return { kind: (px & 3) === 2 ? 2 as const : (px & 3) === 1 ? 1 as const : 0 as const };
    };
    classes = base;

    // The room map, when the robot gives one, has the walls and the rooms.
    if (frame.data.rism && frame.data.ris === 2) {
        try {
            const rism = parseFrame(unpackMap(String(frame.data.rism), model, key));
            if (rism.width === frame.width && rism.height === frame.height) {
                classes = (x, y) => {
                    const px = rism.pixels[x + rism.width * y];
                    if (px >> 7) return { kind: 2 };
                    if (px & 0x7f) return { room: px & 0x7f, kind: 1 };
                    return base(x, y);
                };
                if (rism.data.seg_inf && !frame.data.seg_inf) frame.data.seg_inf = rism.data.seg_inf;
            }
        } catch { /* the plain map is enough */ }
    }

    // Bounding box of what is known, to crop the empty borders.
    let minX = frame.width, minY = frame.height, maxX = -1, maxY = -1;
    for (let y = 0; y < frame.height; y++) {
        for (let x = 0; x < frame.width; x++) {
            if (classes(x, y).kind !== 0) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) throw new Error("The map is empty.");
    minX = Math.max(0, minX - MARGIN); minY = Math.max(0, minY - MARGIN);
    maxX = Math.min(frame.width - 1, maxX + MARGIN); maxY = Math.min(frame.height - 1, maxY + MARGIN);
    const cropWidth = maxX - minX + 1;
    const cropHeight = maxY - minY + 1;
    const width = cropWidth * SCALE;
    const height = cropHeight * SCALE;
    const rgba = Buffer.alloc(width * height * 4);

    const put = (x: number, y: number, color: Rgba) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = (Math.round(y) * width + Math.round(x)) * 4;
        const alpha = color[3] / 255;
        for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(color[c] * alpha + rgba[i + c] * (1 - alpha));
        rgba[i + 3] = Math.max(rgba[i + 3], color[3]);
    };

    // Map pixel (x, y from the bottom) → image point (from the top), in output pixels.
    const toImage = (x: number, y: number) => ({ x: (x - minX) * SCALE, y: (maxY - y) * SCALE });
    // Position in mm → map pixel.
    const toPixel = (p: Point) => ({ x: p.x / frame.pixelSize - frame.left, y: p.y / frame.pixelSize - frame.top });

    const roomSums = new Map<number, { x: number; y: number; n: number }>();
    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const cell = classes(x, y);
            const color = cell.kind === 2 ? WALL : cell.room ? ROOMS[(cell.room - 1) % ROOMS.length] : cell.kind === 1 ? FLOOR : OUTSIDE;
            if (cell.room) {
                const sum = roomSums.get(cell.room) ?? { x: 0, y: 0, n: 0 };
                sum.x += x; sum.y += y; sum.n++;
                roomSums.set(cell.room, sum);
            }
            if (color[3] === 0) continue;
            const origin = toImage(x, y);
            for (let dy = 0; dy < SCALE; dy++) for (let dx = 0; dx < SCALE; dx++) put(origin.x + dx, origin.y + dy, color);
        }
    }

    // Path: "S x,y" starts a line, "L dx,dy" goes on from the last point (mm).
    if (typeof frame.data.tr === "string") {
        let last: { x: number; y: number } | undefined;
        let position = { x: 0, y: 0 };
        for (const match of frame.data.tr.matchAll(/([SL])(-?\d+),(-?\d+)/g)) {
            const [, op, a, b] = match;
            position = op === "S" ? { x: Number(a), y: Number(b) } : { x: position.x + Number(a), y: position.y + Number(b) };
            const pixel = toPixel(position);
            const point = { x: (pixel.x - minX) * SCALE + SCALE / 2, y: (maxY - pixel.y) * SCALE + SCALE / 2 };
            if (op === "L" && last) {
                const steps = Math.max(Math.abs(point.x - last.x), Math.abs(point.y - last.y), 1);
                for (let s = 0; s <= steps; s++) put(last.x + (point.x - last.x) * s / steps, last.y + (point.y - last.y) * s / steps, PATH);
            }
            last = point;
        }
    }

    const disc = (center: { x: number; y: number }, radius: number, color: Rgba) => {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (dx * dx + dy * dy <= radius * radius) put(center.x + dx, center.y + dy, color);
        }
    };
    const place = (p: Point) => {
        const pixel = toPixel(p);
        return { x: (pixel.x - minX) * SCALE + SCALE / 2, y: (maxY - pixel.y) * SCALE + SCALE / 2 };
    };
    const inside = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height;
    const percent = (p: { x: number; y: number }) => ({ x: Math.round(p.x / width * 1000) / 10, y: Math.round(p.y / height * 1000) / 10 });

    const charger = place(frame.charger);
    const hasCharger = (frame.charger.x !== 0 || frame.charger.y !== 0) && inside(charger);
    if (hasCharger) disc(charger, 2 * SCALE, CHARGER);
    const robot = place(frame.robot);
    const hasRobot = inside(robot);
    if (hasRobot) {
        disc(robot, 2 * SCALE + 1, ROBOT);
        disc(robot, 2 * SCALE - 1, ROBOT_INSIDE);
    }

    const names: { [id: string]: string } = {};
    for (const [id, info] of Object.entries<any>(frame.data.seg_inf ?? {})) {
        if (info?.name) names[id] = Buffer.from(String(info.name), "base64").toString("utf8");
    }
    const rooms = [...roomSums.entries()]
        .filter(([, sum]) => sum.n > 20)
        .map(([id, sum]) => {
            const center = toImage(sum.x / sum.n, sum.y / sum.n);
            return { id, name: names[id] || `Pièce ${id}`, ...percent({ x: center.x + SCALE / 2, y: center.y + SCALE / 2 }) };
        })
        .sort((a, b) => a.id - b.id);

    return {
        image: encodePng(width, height, rgba).toString("base64"),
        width,
        height,
        rooms,
        robot: hasRobot ? percent(robot) : undefined,
        charger: hasCharger ? percent(charger) : undefined,
        mapId: frame.mapId,
    };
}
