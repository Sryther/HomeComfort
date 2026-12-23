import express, {NextFunction, Request, Response} from "express";
import CRUDRouting from "../../lib/api/CRUDRouting";
import CRONManager from "../../lib/api/CRONManager";
import Schedule from "../../data/models/schedule/Schedule";
import { describe, describeRouter } from "../../lib/api/openapi";

const crud = new CRUDRouting.CRUDRouter<typeof Schedule>(Schedule);
const router = describeRouter(express.Router(), { tag: "Schedules" });
const scheduleSchema = { $ref: "#/components/schemas/Schedule" };

router.get("/devices/:deviceType/:deviceId", describe(async (req: Request, res: Response, next: NextFunction) => {
    const deviceId = req.params.deviceId;
    const deviceType = req.params.deviceType;

    try {
        const schedules = await Schedule.find({"action.deviceId": deviceId, "action.deviceType": deviceType });

        return res.status(200).send(schedules);
    } catch(error) {
        console.error(`Couldn't retrieve schedules for device ${deviceId} (${deviceType})`, error);
        return res.status(500).send(error);
    }
}, {
    summary: "List the schedules of a device",
    params: { deviceType: "Model name of the device (e.g. `DaikinAirConditioner`)", deviceId: "Identifier of the device" },
    responses: { "200": { description: "Schedules", schema: { type: "array", items: scheduleSchema } } },
}));

// Create: persist the schedule AND register a live cron job so it fires without
// waiting for the next server restart. The generic CRUD create would only save it.
router.post("/", describe(async (req: Request, res: Response) => {
    try {
        const schedule = await Schedule.create(req.body);
        CRONManager.register(schedule);
        console.log(`Created and scheduled job id=${schedule._id} cron="${schedule.cronExpression}"`);
        return res.status(201).send(schedule);
    } catch (error: any) {
        console.error("Couldn't create schedule", error);
        return res.status(500).send(error.message);
    }
}, {
    summary: "Create a schedule and start it",
    body: scheduleSchema,
    responses: { "201": { description: "Created", schema: scheduleSchema } },
}));

// Remove: stop the live cron job and delete the document.
router.delete("/:id", describe(async (req: Request, res: Response) => {
    try {
        await CRONManager.removeJob(req.params.id as string);
        return res.sendStatus(200);
    } catch (error: any) {
        console.error(`Couldn't remove schedule ${req.params.id}`, error);
        return res.status(500).send(error.message);
    }
}, { summary: "Stop and delete a schedule" }));

const withNextRun = (schedule: any) => {
    const json = schedule.toJSON();
    return { ...json, nextRun: CRONManager.nextRun(json) };
};

// List: each schedule with its next run, to show it in the app.
router.get("/", describe(async (req: Request, res: Response) => {
    try {
        const schedules = await Schedule.find();
        return res.status(200).send(schedules.map(withNextRun));
    } catch (error: any) {
        console.error("Couldn't list schedules", error);
        return res.status(500).send(error.message);
    }
}, {
    summary: "List the schedules, with their next run (`nextRun`, null when paused)",
    responses: { "200": { description: "Schedules", schema: { type: "array", items: scheduleSchema } } },
}));

// Update: save the schedule AND replace its live cron job (or stop it when it is paused).
router.put("/:id", describe(async (req: Request, res: Response) => {
    try {
        const schedule = await Schedule.findById(req.params.id);
        if (!schedule) return res.sendStatus(404);
        const { _id, __v, nextRun, ...changes } = req.body ?? {};
        schedule.set(changes);
        await schedule.save();
        CRONManager.register(schedule);
        return res.status(200).send(withNextRun(schedule));
    } catch (error: any) {
        console.error(`Couldn't update schedule ${req.params.id}`, error);
        return res.status(error?.name === "ValidationError" ? 400 : 500).send(error.message);
    }
}, {
    summary: "Update a schedule (e.g. pause it with `enabled: false`) and reschedule it",
    body: scheduleSchema,
    responses: { "200": { description: "Updated", schema: scheduleSchema }, "404": { description: "Schedule not found" } },
}));

// Remaining CRUD operation (get one).
const handlers = crud.handlers();
router.get("/:id", handlers.get);

export default router;
