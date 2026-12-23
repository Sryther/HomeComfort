import { Request, Response, NextFunction, Router } from "express";
import Event from "../../data/models/event/Event";
import { describe, describeRouter } from "../../lib/api/openapi";

const router = describeRouter(Router(), { tag: "Events" });

/**
 * GET /event/latest?limit=200
 */
router.get("/latest", describe(async (req: Request, res: Response, next: NextFunction) => {
    const limit = Math.min(parseInt((req.query.limit as string) || "200", 10), 1000);

    try {
        const events = await Event.find({})
            .sort({ date: -1 })
            .limit(limit);

        return res.status(200).send(events);
    } catch (error) {
        console.error("Couldn't retrieve latest events", error);
        return res.status(500).send(error);
    }
}, {
    summary: "List the latest events (actions received by the server), newest first",
    query: [{ name: "limit", description: "Maximum number of events (default 200, max 1000)", schema: { type: "integer", default: 200, maximum: 1000 } }],
}));

export default router;
