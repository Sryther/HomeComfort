import Notification, { NotificationDocument } from "../../data/models/notification/Notification";
import { broadcast, connectedClients } from "../live/LiveHub";
import { log } from "../logger";
import { sendPush } from "./push";

const SCOPE = "NOTIFY";

/**
 * Notifications (end of cleaning, robot error…): kept 30 days, sent at once to
 * the screens connected (live stream) and to the subscribed phones (Web Push).
 */

export interface NewNotification {
    kind: string;
    title: string;
    body: string;
    severity?: NotificationDocument["severity"];
    deviceType?: string;
    deviceId?: string;
    /** The page opened from the phone notification. */
    url?: string;
}

export const toJSON = (doc: NotificationDocument) => ({
    id: String(doc._id),
    kind: doc.kind,
    title: doc.title,
    body: doc.body,
    severity: doc.severity,
    deviceType: doc.deviceType,
    deviceId: doc.deviceId,
    at: new Date(doc.at).getTime(),
});

/** The notifications already sent to the screens of this instance. */
const broadcasted = new Set<string>();

function toScreens(doc: NotificationDocument) {
    const id = String(doc._id);
    if (broadcasted.has(id)) return;
    broadcasted.add(id);
    if (broadcasted.size > 500) broadcasted.delete(broadcasted.values().next().value!);
    broadcast("notification", toJSON(doc));
}

export async function notify(notification: NewNotification): Promise<NotificationDocument> {
    const { url, ...fields } = notification;
    const doc = await Notification.create({ severity: "info", ...fields, at: new Date() });
    log.info(SCOPE, `${doc.title}: ${doc.body}`);
    toScreens(doc);
    sendPush({ title: doc.title, body: doc.body, tag: `${doc.kind}:${doc.deviceId ?? ""}`, url: url ?? "#/home", severity: doc.severity })
        .catch((error) => log.error(SCOPE, "Web Push failed", error));
    return doc;
}

/**
 * The notifications made by the other instances of the server (they share the
 * database) are sent to the screens of this one too.
 */
export function startNotificationRelay() {
    let since = new Date();
    setInterval(async () => {
        if (connectedClients() === 0) {
            since = new Date();
            return;
        }
        try {
            const docs = await Notification.find({ at: { $gt: since } }).sort({ at: 1 }).limit(50);
            for (const doc of docs) {
                toScreens(doc);
                since = doc.at;
            }
        } catch (error: any) {
            log.debug(SCOPE, `Couldn't read the new notifications: ${error?.message ?? error}`);
        }
    }, 10_000).unref();
}
