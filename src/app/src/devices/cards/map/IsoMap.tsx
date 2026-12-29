import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, IconButton, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { RotateLeft, RotateRight } from "@mui/icons-material";
import { RADIUS } from "../../../theme";

/**
 * The map of the robot, drawn in a canvas: in 3D (isometric view, raised walls
 * and furniture, light and shadows) or seen from above, with a smooth move from
 * one view to the other. It turns by quarter turns, or by dragging it.
 *
 * Scene: a grid of cells (rows from the top), as the server gives it.
 */

export interface MapScene {
    width: number;
    height: number;
    cellSize: number;
    cells: string;
    rooms: Array<{ id: number; name: string; x: number; y: number; area?: number }>;
    path: number[][];
    robot?: { x: number; y: number; angle: number };
    charger?: { x: number; y: number; angle: number };
}

const WALL = 255;
const OUTSIDE = 0;

/** Colors of the rooms, chosen for the dark theme. */
export const ROOM_COLORS = ["#5b8def", "#3fb68b", "#e0a458", "#a87ddb", "#e2777a", "#45b8c4", "#cdb94f", "#8796ee"];
export const roomColor = (id: number) => ROOM_COLORS[(id - 1) % ROOM_COLORS.length];
const FLOOR_COLOR = "#3b4a60";
const SLAB_COLOR = [24, 32, 46];
const WALL_TOP = "#eef2f8";
const WALL_SIDE = [158, 174, 197];

type Rgb = number[];
const hex = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
const rgb = (c: Rgb, k = 1, alpha = 1) => `rgba(${c.map((v) => Math.round(Math.min(255, v * k))).join(",")},${alpha})`;

interface Prepared {
    w: number;
    h: number;
    /** Runs of cells x0, x1, y, by color. */
    floors: Array<{ color: string; runs: number[] }>;
    walls: number[];
    land: number[];
    /** Sides of the walls, and of the floor slab: ax, ay, bx, by, nx, ny. */
    wallFaces: Float32Array;
    slabFaces: Float32Array;
    wallHeight: number;
    slab: number;
    robotRadius: number;
    dock: { w: number; d: number; h: number };
}

function prepare(scene: MapScene): Prepared {
    const { width: w, height: h } = scene;
    const cells = Uint8Array.from(atob(scene.cells), (c) => c.charCodeAt(0));
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? OUTSIDE : cells[y * w + x]);
    // Specks of the laser outside the walls: a wall cell with no floor around and at most one wall beside.
    const specks: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (at(x, y) !== WALL) continue;
        let walls = 0, floor = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const n = at(x + dx, y + dy);
            if (n === WALL) walls++;
            else if (n !== OUTSIDE) floor = true;
        }
        if (!floor && walls <= 1) specks.push(y * w + x);
    }
    for (const i of specks) cells[i] = OUTSIDE;

    const byValue = new Map<number, number[]>();
    const walls: number[] = [];
    const land: number[] = [];
    for (let y = 0; y < h; y++) {
        let x = 0;
        while (x < w) {
            const v = at(x, y);
            let end = x + 1;
            while (end < w && at(end, y) === v) end++;
            if (v !== OUTSIDE) {
                if (v === WALL) walls.push(x, end, y);
                else {
                    if (!byValue.has(v)) byValue.set(v, []);
                    byValue.get(v)!.push(x, end, y);
                }
            }
            x = end;
        }
        // The whole floor, for its shadow and its slab.
        x = 0;
        while (x < w) {
            if (at(x, y) === OUTSIDE) { x++; continue; }
            let end = x + 1;
            while (end < w && at(end, y) !== OUTSIDE) end++;
            land.push(x, end, y);
            x = end;
        }
    }

    const wallFaces: number[] = [];
    const slabFaces: number[] = [];
    const sides = (x: number, y: number, list: number[], open: (v: number) => boolean) => {
        if (open(at(x, y - 1))) list.push(x, y, x + 1, y, 0, -1);
        if (open(at(x, y + 1))) list.push(x, y + 1, x + 1, y + 1, 0, 1);
        if (open(at(x - 1, y))) list.push(x, y, x, y + 1, -1, 0);
        if (open(at(x + 1, y))) list.push(x + 1, y, x + 1, y + 1, 1, 0);
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const v = at(x, y);
            if (v === OUTSIDE) continue;
            if (v === WALL) sides(x, y, wallFaces, (n) => n !== WALL);
            sides(x, y, slabFaces, (n) => n === OUTSIDE);
        }
    }

    const size = Math.max(w, h);
    const mm = (value: number) => value / (scene.cellSize || 50);
    return {
        w,
        h,
        floors: [...byValue.entries()].map(([v, runs]) => ({ color: v >= 1 && v <= 61 ? roomColor(v) : FLOOR_COLOR, runs })),
        walls,
        land,
        wallFaces: Float32Array.from(wallFaces),
        slabFaces: Float32Array.from(slabFaces),
        wallHeight: Math.min(14, Math.max(4, Math.round(size / 26))),
        slab: Math.max(1.5, size / 90),
        // A little bigger than life, to be seen on a whole flat.
        robotRadius: Math.max(mm(175), size / 34),
        dock: { w: Math.max(mm(400), size / 20), d: Math.max(mm(300), size / 28), h: Math.max(mm(250), size / 28) },
    };
}

interface View {
    /** Turn, in radians. */
    yaw: number;
    /** 0: seen from above, 1: 3D. */
    tilt: number;
}

interface Label { id: number; name: string; area?: number; x: number; y: number; color: string; compact: boolean }

/** Extent of the drawn map, for a scale of one pixel per cell. */
function bounds(p: Prepared, view: View) {
    const t = view.tilt;
    const yaw = view.yaw + t * Math.PI / 4;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of [[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]]) {
        for (const z of [-p.slab * t, p.wallHeight * t]) {
            const dx = x - p.w / 2, dy = y - p.h / 2;
            const sx = dx * cos - dy * sin;
            const sy = (dx * sin + dy * cos) * (1 - 0.5 * t) - z * 0.82 * t;
            minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
        }
    }
    return { minX, maxX, minY, maxY };
}

const LABEL_HEIGHT = 24;

/**
 * Places the names of the rooms: near their room, apart from each other, off
 * the robot, the dock and the buttons, inside the map.
 */
function placeLabels(labels: Label[], widths: number[], obstacles: Array<{ x: number; y: number; w: number; h: number }>, width: number, height: number) {
    const items = labels.map((label, i) => ({ x: label.x, y: label.y, w: widths[i], h: LABEL_HEIGHT }));
    const clamp = (item: { x: number; y: number; w: number; h: number }) => {
        item.x = Math.min(width - item.w / 2 - 6, Math.max(item.w / 2 + 6, item.x));
        item.y = Math.min(height - item.h / 2 - 6, Math.max(item.h / 2 + 6, item.y));
    };
    const push = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, share: number) => {
        const overlapX = (a.w + b.w) / 2 + 4 - Math.abs(a.x - b.x);
        const overlapY = (a.h + b.h) / 2 + 3 - Math.abs(a.y - b.y);
        if (overlapX <= 0 || overlapY <= 0) return false;
        // Apart along the shortest way: mostly up and down, the labels being wide.
        if (overlapY < overlapX * 1.5) {
            const direction = a.y < b.y || (a.y === b.y && a.x < b.x) ? -1 : 1;
            a.y += direction * overlapY * share;
            b.y -= direction * overlapY * (1 - share);
        } else {
            const direction = a.x < b.x ? -1 : 1;
            a.x += direction * overlapX * share;
            b.x -= direction * overlapX * (1 - share);
        }
        return true;
    };
    items.forEach(clamp);
    for (let round = 0; round < 80; round++) {
        let moved = false;
        for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) moved = push(items[i], items[j], 0.5) || moved;
            for (const obstacle of obstacles) moved = push(items[i], { ...obstacle }, 1) || moved;
            clamp(items[i]);
        }
        if (!moved) break;
    }
    return labels.map((label, i) => ({ ...label, x: items[i].x, y: items[i].y }));
}

/** `moving`: a frame of a move, drawn faster (simpler shadows, no names). */
function draw(canvas: HTMLCanvasElement, scene: MapScene, p: Prepared, view: View, moving = false): Label[] {
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx || cssW === 0) return [];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const t = view.tilt;
    const yaw = view.yaw + t * Math.PI / 4;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const ey = 1 - 0.5 * t;
    const ez = 0.82 * t;
    const cx = p.w / 2, cy = p.h / 2;
    const wallH = p.wallHeight * t;
    const slab = p.slab * t;

    // Fit the map in the canvas.
    const { minX, maxX, minY, maxY } = bounds(p, view);
    const pad = 14;
    const s = Math.min((cssW - 2 * pad) / (maxX - minX), (cssH - 2 * pad) / (maxY - minY));
    const ox = cssW / 2 - (minX + maxX) / 2 * s;
    const oy = cssH / 2 - (minY + maxY) / 2 * s;

    const px = (x: number, y: number) => ((x - cx) * cos - (y - cy) * sin) * s + ox;
    const py = (x: number, y: number, z: number) => (((x - cx) * sin + (y - cy) * cos) * ey - z * ez) * s + oy;
    const depth = (x: number, y: number) => (x - cx) * sin + (y - cy) * cos;
    const moveTo = (x: number, y: number, z: number, shift = 0) => ctx.moveTo(px(x, y) + shift, py(x, y, z));
    const lineTo = (x: number, y: number, z: number, shift = 0) => ctx.lineTo(px(x, y) + shift, py(x, y, z));
    const runs = (list: number[], z: number, shift = 0) => {
        for (let i = 0; i < list.length; i += 3) {
            const x0 = list[i], x1 = list[i + 1], y = list[i + 2];
            moveTo(x0, y, z, shift); lineTo(x1, y, z, shift); lineTo(x1, y + 1, z, shift); lineTo(x0, y + 1, z, shift); ctx.closePath();
        }
    };
    // A shadow alone: the shape is drawn far away, its shadow brought back.
    const FAR = 100000;
    const shadowOf = (path: (shift: number) => void, color: string, blur: number, dx: number, dy: number) => {
        if (moving) blur = Math.min(blur, 3);
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = blur * dpr;
        ctx.shadowOffsetX = (FAR + dx) * dpr;
        ctx.shadowOffsetY = dy * dpr;
        ctx.fillStyle = "#000";
        ctx.beginPath();
        path(-FAR);
        ctx.fill();
        ctx.restore();
    };
    // Sides of blocks, from the back to the front, in batches of one color.
    const sides = (faces: Float32Array, z0: number, z1: number, base: Rgb) => {
        const visible: number[] = [];
        for (let i = 0; i < faces.length; i += 6) {
            if (faces[i + 4] * sin + faces[i + 5] * cos > 1e-3) visible.push(i);
        }
        visible.sort((a, b) => depth((faces[a] + faces[a + 2]) / 2, (faces[a + 1] + faces[a + 3]) / 2)
            - depth((faces[b] + faces[b + 2]) / 2, (faces[b + 1] + faces[b + 3]) / 2));
        let color = "";
        const flush = () => {
            if (!color) return;
            ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 0.6;
            ctx.fill(); ctx.stroke();
        };
        for (const i of visible) {
            // Light from the top left of the screen.
            const nx = faces[i + 4] * cos - faces[i + 5] * sin;
            const next = rgb(base, 0.78 - 0.2 * nx);
            if (next !== color) { flush(); ctx.beginPath(); color = next; }
            moveTo(faces[i], faces[i + 1], z0); lineTo(faces[i + 2], faces[i + 3], z0);
            lineTo(faces[i + 2], faces[i + 3], z1); lineTo(faces[i], faces[i + 1], z1); ctx.closePath();
        }
        flush();
    };
    // A convex block (robot, dock): its sides facing the viewer, then its top.
    const block = (points: number[][], z0: number, z1: number, base: Rgb, top: string | CanvasGradient) => {
        const n = points.length;
        const mx = points.reduce((a, q) => a + q[0], 0) / n, my = points.reduce((a, q) => a + q[1], 0) / n;
        if (z1 - z0 > 0.01) {
            for (let i = 0; i < n; i++) {
                const [ax, ay] = points[i], [bx, by] = points[(i + 1) % n];
                let nx = by - ay, ny = ax - bx;
                if (nx * ((ax + bx) / 2 - mx) + ny * ((ay + by) / 2 - my) < 0) { nx = -nx; ny = -ny; }
                const len = Math.hypot(nx, ny) || 1;
                if ((nx * sin + ny * cos) / len <= 1e-3) continue;
                const shade = 0.72 - 0.22 * ((nx * cos - ny * sin) / len);
                ctx.beginPath();
                moveTo(ax, ay, z0); lineTo(bx, by, z0); lineTo(bx, by, z1); lineTo(ax, ay, z1); ctx.closePath();
                ctx.fillStyle = rgb(base, shade); ctx.strokeStyle = rgb(base, shade); ctx.lineWidth = 0.5;
                ctx.fill(); ctx.stroke();
            }
        }
        ctx.beginPath();
        points.forEach(([x, y], i) => (i === 0 ? moveTo(x, y, z1) : lineTo(x, y, z1)));
        ctx.closePath();
        ctx.fillStyle = top;
        ctx.fill();
    };
    const circle = (x: number, y: number, r: number, count = 36) =>
        Array.from({ length: count }, (_, i) => [x + r * Math.cos(i / count * 2 * Math.PI), y + r * Math.sin(i / count * 2 * Math.PI)]);

    // 1. Shadow of the whole floor, then its slab.
    shadowOf((shift) => runs(p.land, -slab, shift), "rgba(0,0,0,0.55)", 10 + s * 4 * t, 0, 4 + s * 3 * t);
    if (t > 0.02) sides(p.slabFaces, -slab, 0, SLAB_COLOR);

    // 2. Floors, by room.
    for (const floor of p.floors) {
        ctx.beginPath();
        runs(floor.runs, 0);
        ctx.fillStyle = floor.color;
        ctx.strokeStyle = floor.color;
        ctx.lineWidth = 0.6;
        ctx.fill();
        ctx.stroke();
    }

    // 3. Path of the last cleaning.
    if (scene.path.length > 0) {
        ctx.save();
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(255,255,255,0.62)";
        ctx.lineWidth = Math.max(1.1, Math.min(2.4, s * 0.45));
        if (!moving) {
            ctx.shadowColor = "rgba(255,255,255,0.35)";
            ctx.shadowBlur = 3 * dpr;
        }
        ctx.beginPath();
        for (const line of scene.path) {
            for (let i = 0; i < line.length; i += 2) (i === 0 ? moveTo : lineTo)(line[i], line[i + 1], 0.05);
        }
        ctx.stroke();
        ctx.restore();
    }

    // 4. Walls and furniture: their shadow on the floor, their sides, their tops.
    const light = s * (0.25 + 0.9 * t);
    shadowOf((shift) => runs(p.walls, 0, shift), "rgba(5,10,20,0.6)", 2 + s * (0.6 + 1.6 * t), light, light * 0.8);
    if (t > 0.02) sides(p.wallFaces, 0, wallH, WALL_SIDE);
    ctx.beginPath();
    runs(p.walls, wallH);
    ctx.fillStyle = WALL_TOP;
    ctx.strokeStyle = WALL_TOP;
    ctx.lineWidth = 0.6;
    ctx.fill();
    ctx.stroke();

    // 5. The dock.
    if (scene.charger) {
        const { x, y, angle } = scene.charger;
        const a = angle * Math.PI / 180;
        const fx = Math.cos(a), fy = Math.sin(a); // towards the front of the dock
        const lx = -fy, ly = fx;
        const { w: dw, d: dd, h: dh } = p.dock;
        // The robot docks in front of it: the body is behind the charging point.
        const bx = x - fx * dd * 0.5, by = y - fy * dd * 0.5;
        const corner = (u: number, v: number) => [bx + fx * u + lx * v, by + fy * u + ly * v];
        const body = [corner(-dd / 2, -dw / 2), corner(dd / 2, -dw / 2), corner(dd / 2, dw / 2), corner(-dd / 2, dw / 2)];
        shadowOf((shift) => body.forEach(([qx, qy], i) => (i === 0 ? moveTo : lineTo)(qx, qy, 0, shift)), "rgba(0,0,0,0.55)", 4 + s, light * 0.8, light * 0.6);
        block(body, 0, dh * t + 0.0001, [210, 218, 230], "#e9eef5");
        // Its light, on the top towards the front.
        const [lxp, lyp] = corner(dd * 0.3, 0);
        ctx.beginPath();
        ctx.arc(px(lxp, lyp), py(lxp, lyp, dh * t), Math.max(2, s * p.dock.w * 0.08), 0, 2 * Math.PI);
        ctx.fillStyle = "#4ade80";
        ctx.shadowColor = "#4ade80";
        ctx.shadowBlur = 8 * dpr;
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    // 6. The robot.
    if (scene.robot) {
        const { x, y, angle } = scene.robot;
        const r = p.robotRadius;
        const rh = r * 0.5 * t + 0.0001;
        // Halo on the floor.
        const hx = px(x, y), hy = py(x, y, 0);
        const halo = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 2.6 * s);
        halo.addColorStop(0, "rgba(56,189,248,0.45)");
        halo.addColorStop(1, "rgba(56,189,248,0)");
        ctx.beginPath();
        circle(x, y, r * 2.6).forEach(([qx, qy], i) => (i === 0 ? moveTo : lineTo)(qx, qy, 0));
        ctx.fillStyle = halo;
        ctx.fill();
        shadowOf((shift) => circle(x, y, r).forEach(([qx, qy], i) => (i === 0 ? moveTo : lineTo)(qx, qy, 0, shift)), "rgba(0,0,0,0.6)", 3 + s, light * 0.5, light * 0.4);

        const tx = px(x, y), ty = py(x, y, rh);
        const top = ctx.createRadialGradient(tx - r * s * 0.4, ty - r * s * 0.4 * ey, 0, tx, ty, r * s * 1.2);
        top.addColorStop(0, "#ffffff");
        top.addColorStop(1, "#c9d3e1");
        block(circle(x, y, r), 0, rh, [70, 82, 100], top);
        // Laser turret, and the front of the robot.
        block(circle(x, y, r * 0.36, 24), rh, rh + r * 0.22 * t, [60, 70, 86], "#2f3a4b");
        const a = angle * Math.PI / 180;
        const fx = x + Math.cos(a) * r * 0.7, fy = y + Math.sin(a) * r * 0.7;
        ctx.beginPath();
        ctx.arc(px(fx, fy), py(fx, fy, rh), Math.max(1.8, r * s * 0.14), 0, 2 * Math.PI);
        ctx.fillStyle = "#38bdf8";
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 6 * dpr;
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    // 7. Names of the rooms.
    if (moving) return [];
    const compact = cssW < 480;
    const anchors: Label[] = scene.rooms.map((room) => ({
        id: room.id, name: room.name, area: compact ? undefined : room.area, color: roomColor(room.id), compact,
        x: px(room.x, room.y), y: py(room.x, room.y, 0),
    }));
    const family = getComputedStyle(canvas).fontFamily || "sans-serif";
    const widths = anchors.map((label) => {
        ctx.font = `600 ${compact ? 11 : 12}px ${family}`;
        let width = ctx.measureText(label.name).width + 8 + 6 + 16 + 2;
        if (label.area) {
            ctx.font = `400 11px ${family}`;
            width += ctx.measureText(`${Math.round(label.area)} m²`).width + 6;
        }
        return width;
    });
    const obstacles: Array<{ x: number; y: number; w: number; h: number }> = [
        { x: cssW - 70, y: 26, w: 136, h: 44 },          // 3D / Plan
        { x: cssW - 46, y: cssH - 24, w: 88, h: 44 },    // turn buttons
    ];
    if (scene.robot) {
        const size = p.robotRadius * s * 2 + 10;
        obstacles.push({ x: px(scene.robot.x, scene.robot.y), y: py(scene.robot.x, scene.robot.y, p.robotRadius * 0.25 * t), w: size, h: size * (0.6 + 0.4 * (1 - t)) + 8 });
    }
    if (scene.charger) {
        const size = p.dock.w * s + 8;
        obstacles.push({ x: px(scene.charger.x, scene.charger.y), y: py(scene.charger.x, scene.charger.y, p.dock.h * t * 0.5), w: size, h: size });
    }
    const placed = placeLabels(anchors, widths, obstacles, cssW, cssH);
    placed.forEach((label, i) => {
        const anchor = anchors[i];
        if (Math.hypot(label.x - anchor.x, label.y - anchor.y) < 12) return;
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(label.x, label.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, 3.5, 0, 2 * Math.PI);
        ctx.fillStyle = anchor.color;
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
    });
    return placed;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export default function IsoMap({ scene, height }: { scene: MapScene; height?: number | string }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const container = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const prepared = useMemo(() => prepare(scene), [scene]);
    const [mode, setMode] = useState<"3d" | "plan">("3d");
    const [labels, setLabels] = useState<Label[]>([]);
    const view = useRef<View>({ yaw: 0, tilt: 1 });
    const target = useRef<View>({ yaw: 0, tilt: 1 });
    const frame = useRef<number | null>(null);
    const drag = useRef<{ x: number; yaw: number; moved: boolean } | null>(null);

    const moving = useRef(false);
    const render = useCallback((fast = false) => {
        if (!canvas.current) return;
        const next = draw(canvas.current, scene, prepared, view.current, fast);
        // The names are hidden while the map moves, and placed again once it stops.
        if (!fast || !moving.current) setLabels(next);
        moving.current = fast;
    }, [scene, prepared]);

    // Moves the view towards its target.
    const animate = useCallback(() => {
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        const from = { ...view.current };
        const to = { ...target.current };
        const start = performance.now();
        const step = (now: number) => {
            const k = ease(Math.min(1, (now - start) / 550));
            view.current = { yaw: from.yaw + (to.yaw - from.yaw) * k, tilt: from.tilt + (to.tilt - from.tilt) * k };
            render(k < 1);
            frame.current = k < 1 ? requestAnimationFrame(step) : null;
        };
        frame.current = requestAnimationFrame(step);
    }, [render]);

    useEffect(() => {
        render();
        const element = canvas.current;
        if (!element) return;
        const observer = new ResizeObserver(() => {
            if (frame.current === null && !drag.current) render();
            if (container.current) setWidth(container.current.clientWidth);
        });
        observer.observe(element);
        return () => {
            observer.disconnect();
            if (frame.current !== null) cancelAnimationFrame(frame.current);
        };
    }, [render]);

    const changeMode = (next: "3d" | "plan" | null) => {
        if (!next) return;
        setMode(next);
        target.current = { ...target.current, tilt: next === "3d" ? 1 : 0 };
        animate();
    };
    const turn = (quarter: number) => {
        // From the current turn, to the nearest quarter turn.
        const yaw = Math.round(view.current.yaw / (Math.PI / 2)) * (Math.PI / 2) + quarter * Math.PI / 2;
        target.current = { ...target.current, yaw };
        animate();
    };

    const onPointerDown = (event: React.PointerEvent) => {
        drag.current = { x: event.clientX, yaw: view.current.yaw, moved: false };
    };
    const onPointerMove = (event: React.PointerEvent) => {
        const current = drag.current;
        if (!current) return;
        const dx = event.clientX - current.x;
        if (!current.moved && Math.abs(dx) < 6) return;
        if (!current.moved) {
            current.moved = true;
            (event.target as Element).setPointerCapture?.(event.pointerId);
            if (frame.current !== null) cancelAnimationFrame(frame.current);
        }
        view.current = { ...view.current, yaw: current.yaw + dx * 0.008 };
        target.current = { ...target.current, yaw: view.current.yaw };
        render(true);
    };
    const onPointerUp = () => {
        if (drag.current?.moved) render();
        drag.current = null;
    };

    // Height of the map: from its shape in the chosen view.
    const fitted = useMemo(() => {
        if (height !== undefined || width === 0) return undefined;
        const extent = bounds(prepared, { yaw: target.current.yaw, tilt: mode === "3d" ? 1 : 0 });
        const ratio = (extent.maxY - extent.minY) / (extent.maxX - extent.minX);
        return Math.round(Math.min(560, Math.max(240, (width - 28) * ratio + 28 + 72)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [height, width, mode, prepared, labels.length === 0]);

    const description = `Carte ${mode === "3d" ? "en 3D" : "vue de dessus"} : ${scene.rooms.map((room) => room.name).join(", ") || "pièces non nommées"}`
        + `${scene.robot ? ", position du robot" : ""}${scene.charger ? ", base" : ""}.`;

    return (
        // A dark screen in both themes: the dark colors apply to what is in it (labels, buttons).
        <Box ref={container} data-helix-mode="dark" sx={{
            position: "relative", width: "100%", height: height ?? fitted ?? 320, borderRadius: RADIUS.md, overflow: "hidden", transition: "height .5s ease", color: "text.primary",
            background: "radial-gradient(ellipse at 50% 40%, rgba(56,189,248,0.10), rgba(15,23,42,0) 70%), linear-gradient(180deg, #121a28, #0c121d)",
            border: 1, borderColor: "divider",
        }}>
            <canvas
                ref={canvas}
                role="img"
                aria-label={description}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                style={{ width: "100%", height: "100%", display: "block", touchAction: "pan-y", cursor: "grab" }}
            />
            {labels.map((label) => (
                <Box key={label.id} aria-hidden sx={{
                    position: "absolute", left: label.x, top: label.y, transform: "translate(-50%, -50%)", pointerEvents: "none",
                    display: "flex", alignItems: "center", gap: 0.75, px: 1, height: LABEL_HEIGHT, boxSizing: "border-box", borderRadius: 999, whiteSpace: "nowrap",
                    bgcolor: "rgba(10,16,28,0.78)", border: "1px solid rgba(255,255,255,0.14)", backdropFilter: "blur(4px)",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.35)",
                }}>
                    <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: label.color, flexShrink: 0 }} />
                    <Typography component="span" sx={{ fontSize: label.compact ? 11 : 12, fontWeight: 600, color: "#fff", lineHeight: 1.5 }}>{label.name}</Typography>
                    {label.area ? <Typography component="span" sx={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>{Math.round(label.area)}{"\u00a0"}m²</Typography> : null}
                </Box>
            ))}
            <Stack direction="row" spacing={0.5} sx={{ position: "absolute", top: 8, right: 8, alignItems: "center" }}>
                <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_e, next) => changeMode(next)} aria-label="Vue de la carte"
                    sx={{ bgcolor: "rgba(10,16,28,0.78)", backdropFilter: "blur(4px)", "& .MuiToggleButton-root": { px: 1.25, py: 0.25, fontWeight: 600 } }}>
                    <ToggleButton value="3d">3D</ToggleButton>
                    <ToggleButton value="plan">Plan</ToggleButton>
                </ToggleButtonGroup>
            </Stack>
            <Stack direction="row" spacing={0.5} sx={{ position: "absolute", bottom: 8, right: 8 }}>
                {[{ label: "Tourner vers la gauche", icon: <RotateLeft />, quarter: -1 }, { label: "Tourner vers la droite", icon: <RotateRight />, quarter: 1 }].map((button) => (
                    <Tooltip key={button.quarter} title={button.label}>
                        <IconButton size="small" aria-label={button.label} onClick={() => turn(button.quarter)}
                            sx={{ bgcolor: "rgba(10,16,28,0.78)", border: "1px solid rgba(255,255,255,0.14)", "&:hover": { bgcolor: "rgba(30,41,59,0.9)" } }}>
                            {button.icon}
                        </IconButton>
                    </Tooltip>
                ))}
            </Stack>
        </Box>
    );
}

