import crypto from "crypto";
import webpush from "web-push";

import PushSubscription from "../../data/models/notification/PushSubscription";
import ServerKey from "../../data/models/notification/ServerKey";
import { log } from "../logger";
import { hasSecret, seal, unseal } from "../secrets";

const SCOPE = "PUSH";
const KEY_ID = "vapid";
const PURPOSE = "vapid-key";

/**
 * Web Push: the notifications reach the phones even when the app is closed.
 * The server signs them with its own keys (VAPID), made once and kept in the
 * database, the private key encrypted with HELIX_SECRET. They can also be
 * given in VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.
 */

interface VapidKeys {
    publicKey: string;
    privateKey: string;
}

let keys: Promise<VapidKeys | null> | undefined;

/** Who sends the notifications (asked by the push services). */
const subject = () => process.env.VAPID_SUBJECT || "https://github.com/Sryther/HomeComfort";

async function loadKeys(): Promise<VapidKeys | null> {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
        return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    }
    if (!hasSecret()) {
        log.warn(SCOPE, "HELIX_SECRET is not set: no notification on the phones when the app is closed (Web Push)");
        return null;
    }
    const saved = await ServerKey.findById(KEY_ID).lean();
    if (saved) {
        try {
            return { publicKey: saved.publicKey, privateKey: unseal(PURPOSE, saved.privateKey) };
        } catch {
            // HELIX_SECRET changed: new keys, and the phones subscribe again.
            log.warn(SCOPE, "The Web Push keys could not be read (HELIX_SECRET changed?): new keys, the phones must turn the notifications on again");
            await PushSubscription.deleteMany({});
            await ServerKey.deleteOne({ _id: KEY_ID });
        }
    }
    const made = webpush.generateVAPIDKeys();
    try {
        await ServerKey.create({ _id: KEY_ID, publicKey: made.publicKey, privateKey: seal(PURPOSE, made.privateKey) });
        log.info(SCOPE, "Web Push keys made");
        return made;
    } catch (error: any) {
        // Made at the same time by another instance of the server: its keys are used.
        if (error?.code !== 11000) throw error;
        const other = await ServerKey.findById(KEY_ID).lean();
        return other ? { publicKey: other.publicKey, privateKey: unseal(PURPOSE, other.privateKey) } : null;
    }
}

export function vapidKeys(): Promise<VapidKeys | null> {
    keys ??= loadKeys().catch((error) => {
        log.error(SCOPE, "The Web Push keys could not be loaded", error);
        keys = undefined;
        return null;
    });
    return keys;
}

/** The public key the browsers subscribe with; null when Web Push is not available. */
export const publicKey = async () => (await vapidKeys())?.publicKey ?? null;

export const subscriptionId = (endpoint: string) => crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 32);

export interface PushPayload {
    title: string;
    body: string;
    /** Notifications with the same tag replace each other on the phone. */
    tag?: string;
    /** The page opened when the notification is touched. */
    url?: string;
    severity?: string;
}

/** Sends to every subscribed browser; the ones that unsubscribed are forgotten. Returns how many received it. */
export async function sendPush(payload: PushPayload, only?: string): Promise<number> {
    const vapid = await vapidKeys();
    if (!vapid) return 0;
    const subscriptions = await PushSubscription.find(only ? { _id: only } : {}).lean();
    const results = await Promise.all(subscriptions.map(async (subscription) => {
        try {
            await webpush.sendNotification(
                { endpoint: subscription.endpoint, keys: subscription.keys },
                JSON.stringify(payload),
                { vapidDetails: { subject: subject(), publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 6 * 3600, urgency: "high", timeout: 15_000 },
            );
            await PushSubscription.updateOne({ _id: subscription._id }, { lastSuccessAt: new Date() });
            return true;
        } catch (error: any) {
            const status = error?.statusCode;
            if (status === 404 || status === 410) {
                log.info(SCOPE, `${subscription.label ?? subscription._id}: no longer subscribed, forgotten`);
                await PushSubscription.deleteOne({ _id: subscription._id });
            } else {
                log.warn(SCOPE, `${subscription.label ?? subscription._id}: not sent (${status ?? error?.code ?? error?.message ?? error})`);
            }
            return false;
        }
    }));
    return results.filter(Boolean).length;
}
