import { Request, Response, NextFunction, Router } from "express";
import Event from "../../data/models/event/Event";
import { describe, describeRouter } from "../../lib/api/openapi";
import { RETENTION, retentionStart } from "../../lib/api/EventRetention";
import { badRequest, sendError } from "../../lib/api/errors";
import { EVENT_CATEGORIES, eventFilter } from "../../lib/api/eventFilters";

const router = describeRouter(Router(), { tag: "Events" });

/**
 * GET /event/latest?limit=200
 */
router.get("/latest", describe(async (req: Request, res: Response, next: NextFunction) => {
    const limit = Math.min(parseInt((req.query.limit as string) || "200", 10), 1000);
    const text = (name: string) => typeof req.query[name] === "string" && req.query[name] ? String(req.query[name]) : undefined;
    const category = text("category");
    if (category && !EVENT_CATEGORIES[category]) return badRequest(res, `Type d’action inconnu : ${category}.`);
    const device = text("device");
    if (device && !/^[0-9a-fA-F]{24}$/.test(device)) return badRequest(res, "Identifiant d’équipement invalide.");

    try {
        const filters = await eventFilter({ device, room: text("room"), category });
        if (filters === null) return res.status(200).send([]);
        // Expired events may remain until the next hourly purge.
        const events = await Event.find({ $and: [{ date: { $gte: retentionStart() } }, ...filters] })
            .sort({ date: -1 })
            .limit(limit);

        return res.status(200).send(events);
    } catch (error) {
        return sendError(res, "HISTORY", error, "Impossible de lire l’historique.");
    }
}, {
    summary: `List the latest events (actions received by the server), newest first; events are kept ${RETENTION.amount} ${RETENTION.unit}`,
    query: [
        { name: "limit", description: "Maximum number of events (default 200, max 1000)", schema: { type: "integer", default: 200, maximum: 1000 } },
        { name: "room", description: "Only the events about the devices of this room" },
        { name: "device", description: "Only the events about this device (identifier)" },
        { name: "category", description: "Kind of action, from GET /event/categories" },
    ],
}));

/**
 * GET /event/categories
 */
router.get("/categories", describe(async (_req: Request, res: Response) => {
    return res.status(200).send(Object.entries(EVENT_CATEGORIES).map(([key, { label }]) => ({ key, label })));
}, {
    summary: "The kinds of action the history can be filtered by",
    responses: { "200": { description: "`[{ key, label }]`", schema: { type: "array", items: { type: "object", properties: { key: { type: "string" }, label: { type: "string" } } } } } },
}));

/**
 * DELETE /event
 */
router.delete("/", describe(async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { deletedCount } = await Event.deleteMany({});
        return res.status(200).send({ deleted: deletedCount });
    } catch (error) {
        return sendError(res, "HISTORY", error, "Impossible d’effacer l’historique.");
    }
}, {
    summary: "Delete every event (clears the history)",
    responses: { "200": { description: "Number of deleted events", schema: { type: "object", properties: { deleted: { type: "integer" } } } } },
}));

export default router;
