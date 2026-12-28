import Roborock, { RoborockDocument } from "../../data/models/cleaning/roborock/Roborock";
import VacuumWatch from "../../data/models/notification/VacuumWatch";
import { log } from "../logger";
import { VacuumStatus, vacuumDriver } from "../xiaomi/vacuum";
import { notify } from "./index";

const SCOPE = "VACUUM-WATCH";

/**
 * Follows the robot vacuums, even with no screen open, to notify the end of a
 * cleaning and the errors. Every reading of their state (by a screen, by the
 * live stream or by this monitor) is looked at; the monitor reads a robot
 * itself when nobody did for a while: every 20 s while it cleans, every
 * minute otherwise.
 *
 * The last state seen is kept in the database (VacuumWatch), and each
 * notification is claimed there first: it is sent once, after a restart or
 * with several instances of the server.
 */

const TICK = 20_000;
const IDLE_INTERVAL = 60_000;
const CLEANING_INTERVAL = 20_000;

/** When each robot was last read, and whether it was cleaning. */
const seen = new Map<string, { at: number; cleaning: boolean }>();
/** Last failure written to the journal, per robot (once every 10 minutes at most). */
const lastFailureLog = new Map<string, number>();

const ENDED: VacuumStatus["activity"][] = ["docked", "charging", "idle"];

const formatDuration = (seconds: number) => {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
};

/** The error of the robot (0: none; -1: in error without a code). */
const errorOf = (status: VacuumStatus) => status.errorCode || (status.activity === "error" ? -1 : 0);

/** Looks at a state of a robot: notifies the end of a cleaning or a new error. */
export async function observeVacuum(robot: Pick<RoborockDocument, "_id" | "name">, status: VacuumStatus): Promise<void> {
    const id = String(robot._id);
    const name = robot.name || "Robot aspirateur";
    const cleaningNow = status.activity === "cleaning" || status.activity === "paused" || status.resumable;
    // Read often until it is back on its base.
    seen.set(id, { at: Date.now(), cleaning: cleaningNow || status.activity === "returning" });
    const error = errorOf(status);

    const watch = await VacuumWatch.findById(id).lean();
    if (!watch) {
        // First time: the state as it is, nothing to notify.
        await VacuumWatch.updateOne({ _id: id }, { $setOnInsert: { cleaning: cleaningNow, cleaningSince: cleaningNow ? new Date() : undefined, errorCode: error, activity: status.activity, updatedAt: new Date() } }, { upsert: true })
            .catch((e: any) => { if (e?.code !== 11000) throw e; });
        return;
    }

    // A new error (or another one).
    if (error !== 0 && watch.errorCode !== error) {
        const claimed = await VacuumWatch.findOneAndUpdate({ _id: id, errorCode: { $ne: error } }, { errorCode: error, activity: status.activity, updatedAt: new Date() });
        if (claimed) {
            await notify({
                kind: "vacuum-error",
                severity: "error",
                title: `${name} : problème`,
                body: status.errorLabel || (error > 0 ? `Le robot signale l’erreur ${error}.` : "Le robot signale une erreur."),
                deviceType: "Roborock",
                deviceId: id,
            });
        }
    } else if (error === 0 && watch.errorCode !== 0) {
        await VacuumWatch.updateOne({ _id: id }, { errorCode: 0, updatedAt: new Date() });
    }

    // A cleaning starts.
    if (!watch.cleaning && status.activity === "cleaning") {
        await VacuumWatch.updateOne({ _id: id, cleaning: { $ne: true } }, { cleaning: true, cleaningSince: new Date(), activity: status.activity, updatedAt: new Date() });
        return;
    }

    // The cleaning is over: back on its base (or stopped), and not waiting to resume.
    if (watch.cleaning && !status.resumable && ENDED.includes(status.activity)) {
        const claimed = await VacuumWatch.findOneAndUpdate({ _id: id, cleaning: true }, { cleaning: false, activity: status.activity, updatedAt: new Date() });
        // Stopped away from its base by an error: the error was notified, not an end.
        if (claimed && !(error !== 0 && status.activity === "idle")) {
            const details = [
                status.cleanedArea ? `${status.cleanedArea} m²` : null,
                status.cleaningTime ? `en ${formatDuration(status.cleaningTime)}` : null,
            ].filter(Boolean).join(" ");
            await notify({
                kind: "vacuum-done",
                severity: "success",
                title: `${name} : nettoyage terminé`,
                body: status.activity === "idle"
                    ? `Arrêté avant de rentrer à sa base${details ? ` (${details})` : ""}.`
                    : `${details ? `${details[0].toUpperCase()}${details.slice(1)}, ` : ""}${status.activity === "charging" ? "le robot se recharge sur sa base" : "le robot est sur sa base"}.`,
                deviceType: "Roborock",
                deviceId: id,
            });
        }
        return;
    }

    if (watch.activity !== status.activity) {
        await VacuumWatch.updateOne({ _id: id }, { activity: status.activity, updatedAt: new Date() });
    }
}

/** observeVacuum without waiting, the errors written to the journal. */
export function observeVacuumLater(robot: Pick<RoborockDocument, "_id" | "name">, status: VacuumStatus) {
    observeVacuum(robot, status).catch((error) => log.error(SCOPE, `${robot.name}: the state could not be looked at`, error));
}

async function tick() {
    const robots = await Roborock.find();
    await Promise.all(robots.map(async (robot) => {
        const id = String(robot._id);
        const last = seen.get(id);
        const interval = last?.cleaning ? CLEANING_INTERVAL : IDLE_INTERVAL;
        if (last && Date.now() - last.at < interval - 1000) return;
        log.debug(SCOPE, `${robot.name}: reading the state`);
        try {
            const driver = await vacuumDriver(id, robot);
            await observeVacuum(robot, await driver.status());
        } catch (error: any) {
            // Not configured, off, out of reach: tried again at the next interval.
            seen.set(id, { at: Date.now(), cleaning: last?.cleaning ?? false });
            if (Date.now() - (lastFailureLog.get(id) ?? 0) > 10 * 60_000) {
                lastFailureLog.set(id, Date.now());
                log.warn(SCOPE, `${robot.name}: state not read (${error?.message ?? error})`);
            }
        }
    }));
}

export function startVacuumMonitor() {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            await tick();
        } catch (error: any) {
            log.warn(SCOPE, `Robots not read: ${error?.message ?? error}`);
        } finally {
            running = false;
        }
    };
    log.info(SCOPE, "Watching the robot vacuums (end of cleaning, errors)");
    setTimeout(run, 5_000).unref();
    setInterval(run, TICK).unref();
}
