import crypto from "node:crypto";

import XiaomiSession from "../../../data/models/xiaomi/XiaomiSession";
import { log } from "../../logger";
import { CloudDevice, CloudSession, SessionExpiredError, XiaomiCloud } from "./XiaomiCloud";

/**
 * The Xiaomi cloud session of Helix, used for the maps, the tokens and the
 * control of the robots through the cloud.
 *
 * It is kept in memory and, when the server has a secret (HELIX_SECRET),
 * encrypted in the database (AES-256-GCM): it then survives the restarts and
 * is shared by the instances of the server. Its `passToken` renews it when
 * Xiaomi lets it expire, without asking the user to sign in again. The
 * identifiers used to sign in (e-mail, password, code) are never kept, and
 * signing out erases the session everywhere. Neither is ever logged.
 */

const SCOPE = "XIAOMI";
const RECORD_ID = "session";
/** How often an instance looks for a session saved by another one. */
const SYNC_MS = 30 * 1000;

/** `saved`: written to the database (so that its absence there means "signed out elsewhere"). */
let current: { session: CloudSession; since: Date; updatedAt: Date; saved?: boolean } | undefined;
let devicesCache: { at: number; devices: CloudDevice[] } | undefined;
const DEVICES_CACHE_MS = 5 * 60 * 1000;
let lastSync = 0;
let renewing: Promise<CloudSession> | undefined;

// ---- Encryption ----

/** The key derived from HELIX_SECRET, or undefined when there is none (memory only). */
function secretKey(): Buffer | undefined {
    const secret = process.env.HELIX_SECRET ?? "";
    if (secret.length < 16) return undefined;
    return crypto.createHash("sha256").update(`helix:xiaomi-session:${secret}`).digest();
}

export const canPersist = () => !!secretKey();

export function encryptSession(session: CloudSession, key: Buffer): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const text = Buffer.concat([cipher.update(JSON.stringify(session), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64");
}

export function decryptSession(payload: string, key: Buffer): CloudSession {
    const raw = Buffer.from(payload, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const session = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
    if (!session?.userId || !session?.ssecurity || !session?.serviceToken) throw new Error("Incomplete session");
    return session;
}

// ---- Storage ----

async function save(): Promise<void> {
    const key = secretKey();
    if (!key || !current) return;
    try {
        await XiaomiSession.findByIdAndUpdate(RECORD_ID,
            { payload: encryptSession(current.session, key), since: current.since, updatedAt: current.updatedAt },
            { upsert: true });
        current.saved = true;
    } catch (error: any) {
        log.warn(SCOPE, `The session could not be saved: ${error?.message ?? error}`);
    }
}

/**
 * Takes the session saved in the database, when it is newer than the one in
 * memory (signed in or renewed by another instance), or forgets the one in
 * memory when another instance signed out. At most every 30 seconds, unless
 * `force`.
 */
export async function syncSession(force = false): Promise<void> {
    const key = secretKey();
    if (!key || (!force && Date.now() - lastSync < SYNC_MS)) return;
    lastSync = Date.now();
    try {
        const record = await XiaomiSession.findById(RECORD_ID).lean();
        if (!record) {
            // Signed out elsewhere; a session saved before this instance started is kept until then.
            if (current?.saved && !force) forget();
            return;
        }
        if (current && current.updatedAt.getTime() >= new Date(record.updatedAt).getTime()) return;
        current = { session: decryptSession(record.payload, key), since: new Date(record.since), updatedAt: new Date(record.updatedAt), saved: true };
        devicesCache = undefined;
        log.info(SCOPE, force ? "Xiaomi session restored" : "Xiaomi session taken from the database");
    } catch (error: any) {
        // Another secret, or a damaged record: the user signs in again.
        log.warn(SCOPE, `The saved session could not be read (${error?.message ?? error}): sign in again`);
        await XiaomiSession.deleteOne({ _id: RECORD_ID }).catch(() => undefined);
    }
}

/** At startup: the saved session, if any. */
export async function restoreSession(): Promise<void> {
    if (!canPersist()) {
        log.warn(SCOPE, "HELIX_SECRET is not set (16 characters at least): the Xiaomi session will be lost at each restart");
        return;
    }
    await syncSession(true);
}

// ---- Session ----

function forget() {
    current = undefined;
    devicesCache = undefined;
}

export async function setSession(session: CloudSession, since?: Date): Promise<void> {
    current = { session, since: since ?? new Date(), updatedAt: new Date() };
    devicesCache = undefined;
    if (!since) log.info(SCOPE, `Signed in to the Xiaomi cloud${session.passToken ? " (renewable)" : ""}`);
    await save();
}

export async function clearSession(): Promise<void> {
    forget();
    log.info(SCOPE, "Signed out of the Xiaomi cloud");
    try {
        await XiaomiSession.deleteOne({ _id: RECORD_ID });
    } catch (error: any) {
        log.warn(SCOPE, `The saved session could not be erased: ${error?.message ?? error}`);
    }
}

export const sessionInfo = () => ({
    connected: !!current,
    ...(current ? { since: current.since.toISOString(), renewable: !!current.session.passToken } : {}),
    /** Kept between restarts (HELIX_SECRET set). */
    persistent: canPersist(),
});

export class NotSignedInError extends Error {
    constructor() {
        super("Not signed in to the Xiaomi cloud.");
        this.name = "NotSignedInError";
    }
}

/**
 * A renewed session, from its passToken. Requests running at the same time
 * share one renewal. When Xiaomi refuses it, the session is erased.
 */
async function renew(expired: CloudSession): Promise<CloudSession> {
    // Already renewed (by another request, or another instance).
    if (current && current.session.serviceToken !== expired.serviceToken) return current.session;
    if (!renewing) {
        renewing = (async () => {
            try {
                await syncSession(true);
                if (current && current.session.serviceToken !== expired.serviceToken) return current.session;
                const session = await new XiaomiCloud(expired).renew();
                await setSession(session, current?.since);
                log.info(SCOPE, "Xiaomi session renewed");
                return session;
            } catch (error) {
                log.warn(SCOPE, "The Xiaomi session could not be renewed: sign in again");
                await clearSession();
                throw error instanceof SessionExpiredError ? new NotSignedInError() : error;
            } finally {
                renewing = undefined;
            }
        })();
    }
    return renewing;
}

/** A client on the current session, renewed when it expires. */
export function cloud(): XiaomiCloud {
    if (!current) throw new NotSignedInError();
    return new XiaomiCloud(current.session, { renew });
}

/** Whether Helix is signed in to the Xiaomi account (after a sync with the database). */
export async function signedIn(): Promise<boolean> {
    await syncSession();
    return !!current;
}

/** The devices of the account (cached for 5 minutes). */
export async function cloudDevices(refresh = false): Promise<CloudDevice[]> {
    await syncSession();
    if (!refresh && devicesCache && Date.now() - devicesCache.at < DEVICES_CACHE_MS) return devicesCache.devices;
    const devices = await cloud().allDevices();
    devicesCache = { at: Date.now(), devices };
    return devices;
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
                    await setSession(session);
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
