import moment from "moment";

import Event from "../../data/models/event/Event";
import { log } from "../logger";

/** How long events (the history of the actions received by the server) are kept. */
export const RETENTION = { amount: 1, unit: "month" } as const;

/** How often the events older than the retention are deleted. */
const PURGE_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

const scope = "EVENTS";

/** Date (ms since epoch) before which events are no longer kept. */
export const retentionStart = (): number => moment().subtract(RETENTION.amount, RETENTION.unit).valueOf();

/** Deletes the events older than the retention; returns how many were deleted. */
export async function purgeExpiredEvents(): Promise<number> {
    const { deletedCount } = await Event.deleteMany({ date: { $lt: retentionStart() } });
    if (deletedCount > 0) {
        log.info(scope, `${deletedCount} event(s) older than ${RETENTION.amount} ${RETENTION.unit} deleted`);
    }
    return deletedCount;
}

/** Purges the expired events now, then every hour. */
export function startEventRetention(): void {
    const purge = () => purgeExpiredEvents().catch((error) => log.error(scope, "Could not delete the expired events", error));
    purge();
    setInterval(purge, PURGE_INTERVAL_MS).unref();
}
