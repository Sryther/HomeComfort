import { NextFunction, Request, Response } from "express";
import _ from "lodash";

import Roborock, { RoborockDocument } from "../../../../data/models/cleaning/roborock/Roborock";
import { log } from "../../../../lib/logger";
import { MiioError, MiioTimeoutError, MiioTokenError } from "../../../../lib/xiaomi/miio/MiioClient";
import {
    UnsupportedVacuumError, VACUUM_ACTIONS, VacuumAction, VacuumDriver, vacuumClient, vacuumDriver, vacuumInfo,
} from "../../../../lib/xiaomi/vacuum";

/**
 * Robot vacuums (Xiaomi, Roborock): state and control, whatever the protocol
 * of the robot (see lib/xiaomi/vacuum). Requests that carry a
 * `cronExpression` are turned into schedules by the schedules-and-scenes
 * middleware before reaching these handlers.
 */

const SCOPE = "VACUUM";

/** Names of the first version of the API (miIO commands of the Roborock robots). */
const LEGACY_ACTIONS: { [name: string]: VacuumAction } = {
    app_start: "start",
    app_pause: "pause",
    app_stop: "stop",
    app_charge: "dock",
    find_me: "locate",
};

type RobotHandler = (robot: RoborockDocument, req: Request, res: Response) => Promise<Response>;

/** Finds the robot, runs the handler, and turns the errors into HTTP answers. */
const withRobot = (handler: RobotHandler) => async (req: Request, res: Response, _next: NextFunction): Promise<Response> => {
    let robot: RoborockDocument | null = null;
    try {
        robot = await Roborock.findById(req.params.id);
        if (!robot) return res.sendStatus(404);
        return await handler(robot, req, res);
    } catch (error: any) {
        const name = robot ? `${robot.name} (${robot.ip})` : String(req.params.id);
        log.error(SCOPE, `${name}: ${error?.message ?? error}`);
        if (error instanceof MiioTokenError) return res.status(502).send("Le robot répond mais refuse les commandes : vérifiez son jeton (il change quand le robot est réinitialisé ou réassocié).");
        if (error instanceof MiioTimeoutError) return res.status(504).send("Le robot ne répond pas : vérifiez son adresse IP et qu’il est allumé.");
        if (error instanceof UnsupportedVacuumError) return res.status(501).send(`Ce modèle de robot (${error.model}) n’est pas encore pris en charge.`);
        if (error instanceof MiioError) return res.status(502).send(error.message);
        if (/token|IP address/.test(error?.message ?? "")) return res.status(400).send(error.message);
        return res.status(500).send(error?.message ?? String(error));
    }
};

const driverOf = (robot: RoborockDocument): Promise<VacuumDriver> => vacuumDriver(String(robot._id), robot);

/** GET /:id/info: what the robot says about itself (model, firmware, network…). */
const info = withRobot(async (robot, _req, res) => {
    const answer = await vacuumInfo(String(robot._id), robot);
    // The token of the robot is not given back.
    return res.status(200).json(_.omit(answer, ["token"]));
});

/** GET /:id/capabilities: the actions the robot accepts. */
const capabilities = withRobot(async (robot, _req, res) => {
    const driver = await driverOf(robot);
    return res.status(200).send([...VACUUM_ACTIONS, ...(driver.fanSpeeds().length ? ["fanSpeed"] : [])]);
});

/** GET /:id/capabilities/state: the state of the robot. */
const state = withRobot(async (robot, _req, res) => {
    const driver = await driverOf(robot);
    return res.status(200).json(await driver.status());
});

/** GET /:id/capabilities/state/:data: one value of the state. */
const stateValue = withRobot(async (robot, req, res) => {
    const driver = await driverOf(robot);
    const status: any = await driver.status();
    const value = status[req.params.data as string];
    if (value === undefined) return res.sendStatus(404);
    return res.status(200).send(String(value));
});

/**
 * POST /:id/capabilities/control {action, data}: start, pause, resume, stop,
 * dock, locate, or fanSpeed (with the speed in `data`). The names of the first
 * version (app_start, app_charge…) are still accepted.
 */
const control = withRobot(async (robot, req, res) => {
    const requested = String(req.body?.action ?? "");
    const driver = await driverOf(robot);
    if (requested === "fanSpeed") {
        const value = Number(req.body?.data);
        if (!Number.isFinite(value)) return res.status(400).send("The fan speed is missing.");
        if (!driver.fanSpeeds().some((speed) => speed.value === value)) return res.status(400).send(`Unknown fan speed: ${req.body?.data}`);
        log.info(SCOPE, `${robot.name}: fan speed ${value}`);
        await driver.setFanSpeed(value);
        return res.status(200).json(await driver.status());
    }
    const action = (LEGACY_ACTIONS[requested] ?? requested) as VacuumAction;
    if (!VACUUM_ACTIONS.includes(action)) return res.status(404).send(`Unknown action: ${requested}`);
    log.info(SCOPE, `${robot.name}: ${action}`);
    await driver.run(action);
    return res.status(200).json(await driver.status());
});

/** POST /:id/command {method, params}: a raw miIO command, for the commands Helix does not know. */
const command = withRobot(async (robot, req, res) => {
    const method = req.body?.method;
    if (typeof method !== "string" || !method) return res.status(400).send("The method is missing.");
    log.info(SCOPE, `${robot.name}: raw command ${method}`);
    const result = await vacuumClient(String(robot._id), robot).call(method, req.body?.params ?? []);
    return res.status(200).json({ result });
});

export default { info, capabilities, state, stateValue, control, command };
