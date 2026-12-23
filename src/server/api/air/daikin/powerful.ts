import { ControlInfo, DaikinAC, FanRate, Mode, SpecialModeKind, SpecialModeResponse } from "daikin-controller";

import DaikinAirConditioner, { DaikinAirConditionerDocument } from "../../../data/models/air/daikin/AirConditionner";
import PowerfulRun, { PowerfulRunDocument } from "../../../data/models/air/daikin/PowerfulRun";
import { log } from "../../../lib/logger";
import { activeSpecialModes, addressOf, connect, getControl, setControl, setSpecialMode } from "./client";

/**
 * "Puissant": a fast heating or cooling for a limited time, as the official
 * Daikin app offers it.
 *
 * The unit's own POWERFUL special mode is used when it accepts it (Daikin
 * units end it by themselves after 20 minutes); Helix also turns it off when
 * the chosen duration is over. Units that refuse it get a "boost" instead:
 * highest fan speed and a target temperature 3 °C further, then their
 * previous settings back at the end.
 */

export const DEFAULT_MINUTES = 20;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 60;

/** How far the boost pushes the target temperature, and its limits. */
const BOOST_DELTA = 3;
const MAX_HEATING_TARGET = 30;
const MIN_COOLING_TARGET = 18;

const POWERFUL_CODE = SpecialModeResponse.POWERFUL;
const SCOPE = "DAIKIN";

export interface PowerfulStatus {
    active: boolean;
    method?: "native" | "boost";
    startedAt?: string;
    until?: string;
}

const timers = new Map<string, NodeJS.Timeout>();

/** Longest delay accepted by setTimeout (about 24.8 days). */
const MAX_TIMEOUT = 2 ** 31 - 1;

/** When the unit does not answer at the end of a run, it is asked again every minute, for an hour. */
const RETRY_MS = 60000;
const MAX_RETRIES = 60;

function schedule(run: PowerfulRunDocument) {
    const id = String(run.airConditioner);
    const delay = Math.min(MAX_TIMEOUT, Math.max(0, run.until.getTime() - Date.now()));
    scheduleStop(id, delay, 0);
}

function scheduleStop(id: string, delay: number, attempt: number) {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => {
        timers.delete(id);
        stopPowerful(id, "durée écoulée").catch((error) => {
            log.error(SCOPE, `Couldn't end the powerful run of ${id} (attempt ${attempt + 1}): ${error?.message ?? error}`);
            if (attempt + 1 < MAX_RETRIES) scheduleStop(id, RETRY_MS, attempt + 1);
        });
    }, delay));
}

const toStatus = (run: PowerfulRunDocument | null): PowerfulStatus => run
    ? { active: true, method: run.method, startedAt: run.startedAt.toISOString(), until: run.until.toISOString() }
    : { active: false };

/** The settings of the boost, from the current ones. */
function boostSettings(control: ControlInfo): Partial<ControlInfo> {
    const settings: Partial<ControlInfo> = { fanRate: FanRate.LEVEL_5 };
    const target = typeof control.targetTemperature === "number" ? control.targetTemperature : undefined;
    if (target !== undefined && control.mode === Mode.HOT) {
        settings.targetTemperature = Math.min(MAX_HEATING_TARGET, Math.max(target, target + BOOST_DELTA));
    } else if (target !== undefined && control.mode === Mode.COLD) {
        settings.targetTemperature = Math.max(MIN_COOLING_TARGET, Math.min(target, target - BOOST_DELTA));
    }
    return settings;
}

/**
 * Starts (or restarts) "Puissant" for `minutes`. Turns the unit on first if it
 * is off.
 */
export async function startPowerful(ac: DaikinAirConditionerDocument, minutes = DEFAULT_MINUTES): Promise<PowerfulStatus> {
    const duration = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(Number(minutes) || DEFAULT_MINUTES)));
    const id = String(ac._id);

    // A run in progress is ended first, so that a boost puts back the right settings.
    if (await PowerfulRun.exists({ airConditioner: ac._id })) await stopPowerful(id, "relance");

    const daikin = await connect(ac);
    let control = await getControl(daikin);
    if (!control.power) control = await setControl(daikin, { power: true });

    let method: "native" | "boost" = "native";
    try {
        await setSpecialMode(daikin, SpecialModeKind.POWERFUL, true);
        control = await getControl(daikin);
        if (!activeSpecialModes(control).includes(POWERFUL_CODE)) method = "boost";
    } catch (error: any) {
        log.warn(SCOPE, `${ac.name} (${addressOf(ac)}) refused the POWERFUL mode (${error?.message ?? error}): boost instead`);
        method = "boost";
    }

    const until = new Date(Date.now() + duration * 60000);
    let run: PowerfulRunDocument;
    if (method === "native") {
        run = await PowerfulRun.create({ airConditioner: ac._id, method, until });
    } else {
        const applied = boostSettings(control);
        const restore = { fanRate: control.fanRate, ...(applied.targetTemperature !== undefined ? { targetTemperature: control.targetTemperature } : {}) };
        await setControl(daikin, applied);
        run = await PowerfulRun.create({ airConditioner: ac._id, method, until, restore, applied: { fanRate: applied.fanRate, targetTemperature: applied.targetTemperature } });
    }
    log.info(SCOPE, `${ac.name}: powerful (${method}) until ${until.toISOString()}`);
    schedule(run);
    return toStatus(run);
}

/** Ends "Puissant": turns the special mode off, or puts back the settings changed by the boost. */
export async function stopPowerful(airConditionerId: string, reason = "arrêt demandé"): Promise<PowerfulStatus> {
    clearTimeout(timers.get(airConditionerId));
    timers.delete(airConditionerId);

    const run = await PowerfulRun.findOne({ airConditioner: airConditionerId });
    const ac = await DaikinAirConditioner.findById(airConditionerId);
    if (!ac) {
        await run?.deleteOne();
        return { active: false };
    }

    const daikin = await connect(ac);
    if (!run || run.method === "native") {
        // Also when Helix did not start it: "stop" means stop.
        const control = await getControl(daikin);
        if (activeSpecialModes(control).includes(POWERFUL_CODE)) await setSpecialMode(daikin, SpecialModeKind.POWERFUL, false);
    } else {
        await restoreBoost(daikin, run);
    }
    await run?.deleteOne();
    log.info(SCOPE, `${ac.name}: powerful ended (${reason})`);
    return { active: false };
}

/** Puts back each setting the boost changed, unless the user changed it since. */
async function restoreBoost(daikin: DaikinAC, run: PowerfulRunDocument) {
    const control = await getControl(daikin);
    const restore: Partial<ControlInfo> = {};
    const applied = run.applied ?? {};
    const previous = run.restore ?? {};
    if (previous.fanRate !== undefined && control.fanRate === applied.fanRate) restore.fanRate = previous.fanRate as any;
    if (previous.targetTemperature !== undefined && control.targetTemperature === applied.targetTemperature) {
        restore.targetTemperature = previous.targetTemperature as any;
    }
    if (Object.keys(restore).length > 0) await setControl(daikin, restore);
}

/**
 * The run in progress. A native run that the unit ended by itself (after
 * 20 minutes, or turned off with the remote) is forgotten.
 */
export async function powerfulStatus(ac: DaikinAirConditionerDocument, control: ControlInfo | null): Promise<PowerfulStatus> {
    const run = await PowerfulRun.findOne({ airConditioner: ac._id });
    if (run?.method === "native" && control && !activeSpecialModes(control).includes(POWERFUL_CODE)) {
        clearTimeout(timers.get(String(ac._id)));
        timers.delete(String(ac._id));
        await run.deleteOne();
        return { active: false };
    }
    return toStatus(run);
}

/** After a restart: ends the runs that are over, and schedules the end of the others. */
export async function resumePowerfulRuns() {
    const runs = await PowerfulRun.find();
    for (const run of runs) {
        if (run.until.getTime() <= Date.now()) {
            await stopPowerful(String(run.airConditioner), "durée écoulée pendant l’arrêt du serveur")
                .catch((error) => log.error(SCOPE, `Couldn't end the powerful run of ${run.airConditioner}: ${error?.message ?? error}`));
        } else {
            schedule(run);
        }
    }
    if (runs.length > 0) log.info(SCOPE, `${runs.length} powerful run(s) resumed`);
}
