import { Request, Response, Router } from "express";

import DaikinAirConditioner from "../../data/models/air/daikin/AirConditionner";
import Roborock from "../../data/models/cleaning/roborock/Roborock";
import HomeOrder from "../../data/models/HomeOrder";
import Light from "../../data/models/light/hue/Light";
import Endpoint from "../../data/models/network/Endpoint";
import Lumene from "../../data/models/projection-screen/lumene/Lumene";
import ViewSonic from "../../data/models/video-projector/viewsonic/ViewSonic";
import EpsonProjector from "../../data/models/video-projector/epson/Epson";
import { describe, describeRouter } from "../../lib/api/openapi";
import { badRequest, sendError } from "../../lib/api/errors";

const router = describeRouter(Router(), { tag: "Rooms" });

const DEVICE_MODELS = [DaikinAirConditioner, Roborock, Light, Endpoint, Lumene, ViewSonic, EpsonProjector] as const;

/**
 * GET /rooms
 */
router.get("/", describe(async (req: Request, res: Response) => {
    try {
        const lists = await Promise.all(DEVICE_MODELS.map((model: any) => model.distinct("room")));
        const rooms = [...new Set(lists.flat().map((room: any) => String(room ?? "").trim()).filter((room) => room !== ""))]
            .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
        return res.status(200).send(rooms);
    } catch (error) {
        return sendError(res, "ROOMS", error, "Impossible de lire la liste des pièces.");
    }
}, {
    summary: "List the rooms given to the devices, sorted by name",
    responses: { "200": { description: "Room names", schema: { type: "array", items: { type: "string" } } } },
}));

const ORDER_ID = "home";
const MAX_ENTRIES = 1000;

const orderOf = (doc: any) => ({ rooms: doc?.rooms ?? [], devices: doc?.devices ?? [], updatedAt: doc?.updatedAt });

/** A list of short strings, without duplicates; undefined when it is not one. */
function names(value: unknown, trim: boolean): string[] | undefined {
    if (!Array.isArray(value) || value.length > MAX_ENTRIES) return undefined;
    if (!value.every((item) => typeof item === "string" && item.length <= 200)) return undefined;
    return [...new Set((value as string[]).map((item) => (trim ? item.trim() : item)))];
}

/**
 * GET /rooms/order
 */
router.get("/order", describe(async (_req: Request, res: Response) => {
    try {
        return res.status(200).json(orderOf(await HomeOrder.findById(ORDER_ID).lean()));
    } catch (error) {
        return sendError(res, "ROOMS", error, "Impossible de lire l’ordre de la page Maison.");
    }
}, {
    summary: "Order of the rooms and devices on the home page",
    description: "`rooms`: room names, first shown first (\"\" for the devices without a room). `devices`: \"kind:id\" (kinds: air, light, computer, screen, projector, vacuum), first shown first in their room. What is not listed comes after, in the default order (rooms by name, devices by type then name). Empty lists by default.",
    responses: { "200": { description: "`{ rooms, devices, updatedAt? }`" } },
}));

/**
 * PUT /rooms/order {rooms, devices}
 */
router.put("/order", describe(async (req: Request, res: Response) => {
    const rooms = names(req.body?.rooms, true);
    const devices = names(req.body?.devices, false);
    if (!rooms || !devices) return badRequest(res, `L’ordre doit contenir deux listes de noms (rooms, devices), de ${MAX_ENTRIES} éléments au plus.`);
    try {
        const doc = await HomeOrder.findByIdAndUpdate(ORDER_ID, { rooms, devices, updatedAt: new Date() }, { upsert: true, new: true }).lean();
        return res.status(200).json(orderOf(doc));
    } catch (error) {
        return sendError(res, "ROOMS", error, "Impossible d’enregistrer l’ordre de la page Maison.");
    }
}, {
    summary: "Save the order of the rooms and devices on the home page",
    description: "Replaces the whole order. Empty lists: back to the default order.",
    body: {
        type: "object",
        required: ["rooms", "devices"],
        properties: {
            rooms: { type: "array", items: { type: "string" }, example: ["Séjour", "Cuisine"] },
            devices: { type: "array", items: { type: "string" }, example: ["vacuum:6b2c26ce5580a1441d9fad16"] },
        },
    },
    responses: { "200": { description: "The order saved" }, "400": { description: "Not lists of names" } },
}));

export default router;
