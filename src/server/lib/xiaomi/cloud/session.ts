import crypto from "node:crypto";

import { log } from "../../logger";
import { CloudDevice, CloudSession, XiaomiCloud } from "./XiaomiCloud";

/**
 * The Xiaomi cloud session of Helix: kept in memory only, never written to the
 * database or the logs. It is lost when the server restarts, and can be closed
 * at any time; the user then signs in again (to renew a token or see a map).
 * The identifiers used to sign in are never kept.
 */

const SCOPE = "XIAOMI";

let current: { session: CloudSession; since: Date } | undefined;
let devicesCache: { at: number; devices: CloudDevice[] } | undefined;
const DEVICES_CACHE_MS = 5 * 60 * 1000;

export function setSession(session: CloudSession) {
    current = { session, since: new Date() };
    devicesCache = undefined;
    log.info(SCOPE, "Signed in to the Xiaomi cloud");
}

export function clearSession() {
    current = undefined;
    devicesCache = undefined;
    log.info(SCOPE, "Signed out of the Xiaomi cloud");
}

export const sessionInfo = () => current ? { connected: true, since: current.since.toISOString() } : { connected: false };

export class NotSignedInError extends Error {
    constructor() {
        super("Not signed in to the Xiaomi cloud.");
        this.name = "NotSignedInError";
    }
}

/** A client on the current session. */
export function cloud(): XiaomiCloud {
    if (!current) throw new NotSignedInError();
    return new XiaomiCloud(current.session);
}

/** The devices of the account (cached for 5 minutes). */
export async function cloudDevices(refresh = false): Promise<CloudDevice[]> {
    if (!refresh && devicesCache && Date.now() - devicesCache.at < DEVICES_CACHE_MS) return devicesCache.devices;
    try {
        const devices = await cloud().allDevices();
        devicesCache = { at: Date.now(), devices };
        return devices;
    } catch (error: any) {
        if (/expired/.test(error?.message ?? "")) clearSession();
        throw error;
    }
}

// ---- Sign-in by QR code ----

interface QrLogin { status: "pending" | "connected" | "expired" | "failed"; image: string; loginUrl?: string; expiresAt: number }
const qrLogins = new Map<string, QrLogin>();

/** Starts a sign-in by QR code; the server waits for the scan in the background. */
export async function startQrLogin(): Promise<{ id: string } & QrLogin> {
    const client = new XiaomiCloud();
    const qr = await client.startQrLogin();
    const id = crypto.randomUUID();
    const login: QrLogin = { status: "pending", image: qr.image, loginUrl: qr.loginUrl, expiresAt: Date.now() + qr.timeout * 1000 };
    qrLogins.set(id, login);

    (async () => {
        while (login.status === "pending" && Date.now() < login.expiresAt) {
            try {
                const session = await client.waitForQrLogin(qr.poll, Math.max(1000, Math.min(60000, login.expiresAt - Date.now())));
                // Not when the user gave up meanwhile.
                if (session && login.status === "pending") {
                    setSession(session);
                    login.status = "connected";
                }
            } catch (error: any) {
                // A long poll that ends without a scan is a timeout: ask again.
                if (error?.name !== "TimeoutError" && error?.name !== "AbortError") {
                    log.warn(SCOPE, `QR sign-in failed: ${error?.message ?? error}`);
                    login.status = "failed";
                }
            }
        }
        if (login.status === "pending") login.status = "expired";
        setTimeout(() => qrLogins.delete(id), 10 * 60 * 1000).unref();
    })();

    return { id, ...login };
}

export const qrLogin = (id: string) => qrLogins.get(id);

/** Stops waiting for a QR code (the user closed the window). */
export function cancelQrLogin(id: string) {
    const login = qrLogins.get(id);
    if (login && login.status === "pending") login.status = "expired";
}
