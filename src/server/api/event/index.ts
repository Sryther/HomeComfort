import { Request, Response, NextFunction, Router } from "express";
import Event from "../../data/models/event/Event";
import { describe, describeRouter } from "../../lib/api/openapi";
import { RETENTION, retentionStart } from "../../lib/api/EventRetention";
import { sendError } from "../../lib/api/errors";

const router = describeRouter(Router(), { tag: "Events" });

/**
 * GET /event/latest?limit=200
 */
router.get("/latest", describe(async (req: Request, res: Response, next: NextFunction) => {
    const limit = Math.min(parseInt((req.query.limit as string) || "200", 10), 1000);

    try {
        // Expired events may remain until the next hourly purge.
        const events = await Event.find({ date: { $gte: retentionStart() } })
            .sort({ date: -1 })
            .limit(limit);

        return res.status(200).send(events);
    } catch (error) {
        return sendError(res, "HISTORY", error, "Impossible de lire l’historique.");
    }
}, {
    summary: `List the latest events (actions received by the server), newest first; events are kept ${RETENTION.amount} ${RETENTION.unit}`,
    query: [{ name: "limit", description: "Maximum number of events (default 200, max 1000)", schema: { type: "integer", default: 200, maximum: 1000 } }],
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
