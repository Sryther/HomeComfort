import { Request, Response, Router } from "express";

import DaikinAirConditioner from "../../data/models/air/daikin/AirConditionner";
import Roborock from "../../data/models/cleaning/roborock/Roborock";
import Light from "../../data/models/light/hue/Light";
import Endpoint from "../../data/models/network/Endpoint";
import Lumene from "../../data/models/projection-screen/lumene/Lumene";
import ViewSonic from "../../data/models/video-projector/viewsonic/ViewSonic";
import { describe, describeRouter } from "../../lib/api/openapi";

const router = describeRouter(Router(), { tag: "Rooms" });

const DEVICE_MODELS = [DaikinAirConditioner, Roborock, Light, Endpoint, Lumene, ViewSonic] as const;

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
        console.error("Couldn't list the rooms", error);
        return res.status(500).send(error);
    }
}, {
    summary: "List the rooms given to the devices, sorted by name",
    responses: { "200": { description: "Room names", schema: { type: "array", items: { type: "string" } } } },
}));

export default router;
