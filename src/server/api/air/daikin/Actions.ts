import { NextFunction, Request, Response } from "express";
import _ from "lodash";
import { ControlInfo, FanDirection, FanRate, Mode, SpecialModeKind, SpecialModeResponse } from "daikin-controller";

import DaikinAirConditioner, { DaikinAirConditionerDocument } from "../../../data/models/air/daikin/AirConditionner";
import { log } from "../../../lib/logger";
import { addressOf, call, connect, discover as discoverUnits, getControl, setControl, setSpecialMode } from "./client";
import { DEFAULT_MINUTES, powerfulStatus, startPowerful, stopPowerful } from "./powerful";

/**
 * Daikin air conditioners: state, settings, special modes ("Puissant",
 * "Éco", purification) and the LED of the Wi-Fi adapter.
 *
 * The API speaks with names (`"COLD"`, `"LEVEL_3"`…); the units with codes.
 * Requests that carry a `cronExpression` are turned into schedules by the
 * schedules-and-scenes middleware before reaching these handlers.
 */

const SCOPE = "DAIKIN";

/** The name of a code in one of the daikin-controller tables ("3" → "COLD"). */
const nameOf = (table: { [name: string]: unknown }, code: unknown): string | undefined =>
    _.findKey(table, (value) => value === code);

/** The code of a name (or of a code) in one of the tables; undefined when unknown. */
function codeOf<T>(table: { [name: string]: T }, value: unknown): T | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value === "string" && value in table) return table[value];
    return Object.values(table).find((code) => String(code) === String(value));
}

const SPECIAL_MODE_KINDS: { [name: string]: SpecialModeKind } = {
    STREAMER: SpecialModeKind.STREAMER,
    POWERFUL: SpecialModeKind.POWERFUL,
    ECONO: SpecialModeKind.ECONO,
};

/** The control information with names instead of codes, as the app reads it. */
const formatControl = (control: ControlInfo) => ({
    ...control,
    mode: nameOf(Mode, control.mode),
    // "" (no special mode) is "N/A" in the table: left out.
    specialMode: control.specialMode ? nameOf(SpecialModeResponse, control.specialMode) : undefined,
    fanDirection: nameOf(FanDirection, control.fanDirection),
    fanRate: nameOf(FanRate, control.fanRate),
});

async function findAirConditioner(req: Request, res: Response): Promise<DaikinAirConditionerDocument | null> {
    const ac = await DaikinAirConditioner.findById(req.params.id);
    if (!ac) res.sendStatus(404);
    return ac;
}

const unreachable = (res: Response, ac: DaikinAirConditionerDocument, what: string, error: any) => {
    log.error(SCOPE, `Couldn't ${what} on ${ac.name} (${addressOf(ac)}): ${error?.message ?? error}`);
    return res.status(500).send(error?.message ?? String(error));
};

/** POST /discover: looks for units on the local network. */
const discover = async (req: Request, res: Response): Promise<Response> => {
    const numberOfDevices = Number(req.body?.numberOfDevices);
    if (!numberOfDevices) return res.sendStatus(400);
    return res.send(await discoverUnits(numberOfDevices));
};

/** Consumption readings change slowly: they are read at most every 10 minutes. */
const POWER_CACHE_MS = 10 * 60 * 1000;
const powerCache = new Map<string, { at: number, week: unknown, year: unknown }>();

/**
 * GET /:id/information: the state of the unit. The model information is read
 * once (when connecting), the consumption at most every 10 minutes: the
 * adapters do not like many requests.
 */
const getInformation = async (req: Request, res: Response): Promise<Response> => {
    try {
        const ac = await findAirConditioner(req, res);
        if (!ac) return res;
        try {
            const daikin = await connect(ac);
            const commonBasic = await call((cb) => daikin.getCommonBasicInfo(cb));
            const acControl = await getControl(daikin);
            const acSensor = await call((cb) => daikin.getACSensorInfo(cb));

            const key = String(ac._id);
            let power = powerCache.get(key);
            if (!power || Date.now() - power.at > POWER_CACHE_MS) {
                const week = await call((cb) => daikin.getACWeekPower(cb)).catch(() => null);
                const year = await call((cb) => daikin.getACYearPower(cb)).catch(() => null);
                power = { at: Date.now(), week, year };
                powerCache.set(key, power);
            }

            return res.status(200).send({
                commonBasic,
                acControl: formatControl(acControl),
                acSensor,
                acModel: daikin.currentACModelInfo,
                acWeekPower: power.week,
                acYearPower: power.year,
                powerful: await powerfulStatus(ac, acControl),
            });
        } catch (error) {
            return unreachable(res, ac, "read the state", error);
        }
    } catch (error: any) {
        return res.status(500).send(error?.message ?? error);
    }
};

/**
 * POST|PUT /:id/set-values: changes the settings given (power, mode,
 * targetTemperature, targetHumidity, fanRate, fanDirection), or turns a special
 * mode on or off (`specialMode` + `specialModeActive`; `minutes` for POWERFUL).
 */
const setValues = async (req: Request, res: Response): Promise<Response> => {
    try {
        const body = req.body ?? {};
        const ac = await findAirConditioner(req, res);
        if (!ac) return res;

        if (!_.isNil(body.specialMode) && body.specialMode !== "") {
            const kind = codeOf(SPECIAL_MODE_KINDS, body.specialMode);
            if (kind === undefined) return res.status(400).send(`Unknown special mode: ${body.specialMode}`);
            const active = body.specialModeActive === undefined ? true : body.specialModeActive === true || body.specialModeActive === 1 || body.specialModeActive === "1" || body.specialModeActive === "true";
            try {
                if (kind === SpecialModeKind.POWERFUL) {
                    const status = active ? await startPowerful(ac, body.minutes ?? DEFAULT_MINUTES) : await stopPowerful(String(ac._id));
                    return res.status(200).send({ powerful: status });
                }
                const daikin = await connect(ac);
                log.info(SCOPE, `${ac.name}: special mode ${body.specialMode} ${active ? "on" : "off"}`);
                await setSpecialMode(daikin, kind, active);
                return res.status(200).send(formatControl(await getControl(daikin)));
            } catch (error) {
                return unreachable(res, ac, `set the special mode ${body.specialMode}`, error);
            }
        }

        const values: Partial<ControlInfo> = {};
        if (!_.isNil(body.power)) values.power = body.power === true || body.power === 1 || body.power === "1" || body.power === "true" || body.power === "ON";
        if (!_.isNil(body.mode)) {
            const mode = codeOf(Mode, body.mode);
            if (mode === undefined) return res.status(400).send(`Unknown mode: ${body.mode}`);
            values.mode = mode;
        }
        if (!_.isNil(body.targetTemperature)) values.targetTemperature = body.targetTemperature === "M" ? "M" : Number(body.targetTemperature);
        if (!_.isNil(body.targetHumidity)) values.targetHumidity = body.targetHumidity === "AUTO" ? "AUTO" : Number(body.targetHumidity);
        if (!_.isNil(body.fanRate)) {
            const fanRate = codeOf(FanRate, body.fanRate);
            if (fanRate === undefined) return res.status(400).send(`Unknown fan rate: ${body.fanRate}`);
            values.fanRate = fanRate;
        }
        if (!_.isNil(body.fanDirection)) {
            const fanDirection = codeOf(FanDirection, body.fanDirection);
            if (fanDirection === undefined) return res.status(400).send(`Unknown fan direction: ${body.fanDirection}`);
            values.fanDirection = fanDirection;
        }
        if (Number.isNaN(values.targetTemperature) || Number.isNaN(values.targetHumidity)) return res.status(400).send("Invalid number.");
        if (_.isEmpty(values)) return res.status(400).send("No values given.");

        try {
            const daikin = await connect(ac);
            log.info(SCOPE, `${ac.name}: ${JSON.stringify(values)}`);
            return res.status(200).send(formatControl(await setControl(daikin, values)));
        } catch (error) {
            return unreachable(res, ac, "change the settings", error);
        }
    } catch (error: any) {
        return res.status(500).send(error?.message ?? error);
    }
};

/**
 * POST /:id/powerful: "Puissant" on (`enabled: true`, for `minutes`, 20 by
 * default) or off.
 */
const powerful = async (req: Request, res: Response): Promise<Response> => {
    try {
        const ac = await findAirConditioner(req, res);
        if (!ac) return res;
        try {
            const status = req.body?.enabled === false
                ? await stopPowerful(String(ac._id))
                : await startPowerful(ac, req.body?.minutes ?? DEFAULT_MINUTES);
            return res.status(200).send(status);
        } catch (error) {
            return unreachable(res, ac, "change the powerful mode", error);
        }
    } catch (error: any) {
        return res.status(500).send(error?.message ?? error);
    }
};

/**
 * POST /:id/leds: turns the LED of the Wi-Fi adapter on or off. The local API
 * of the adapter cannot reach the lamps of the indoor unit itself.
 */
const enableLEDs = async (req: Request, res: Response): Promise<Response> => {
    try {
        const ac = await findAirConditioner(req, res);
        if (!ac) return res;
        const enabled = req.body?.enabled === true || req.body?.enabled === "true" || req.body?.enabled === 1;
        try {
            const daikin = await connect(ac);
            log.info(SCOPE, `${ac.name}: adapter LED ${enabled ? "on" : "off"}`);
            await call((cb) => (enabled ? daikin.enableAdapterLED(cb) : daikin.disableAdapterLED(cb)));
            return res.status(200).send({ led: daikin.currentCommonBasicInfo?.led ?? enabled });
        } catch (error) {
            return unreachable(res, ac, "change the adapter LED", error);
        }
    } catch (error: any) {
        return res.status(500).send(error?.message ?? error);
    }
};

export default { setValues, discover, getInformation, enableLEDs, powerful };
