import ApiClient from "../api-client";

/**
 * The notifications of the server (end of cleaning, robot error…), and their
 * reception on this device when the app is closed (Web Push, service worker).
 */

export interface AppNotification {
    id: string;
    kind: string;
    title: string;
    body: string;
    severity?: "info" | "success" | "warning" | "error";
    deviceId?: string;
    at: number;
}

const api = () => ApiClient.getInstance();
const SUBSCRIPTION_KEY = "helix.push.subscription";
const SEEN_KEY = "helix.notifications.seenAt";

export const notificationsApi = {
    list: async (limit = 30): Promise<AppNotification[]> => (await api().get("/notifications", { params: { limit } })).data,
    push: async (): Promise<{ available: boolean; publicKey?: string; reason?: string }> => (await api().get("/notifications/push")).data,
    subscribe: async (subscription: PushSubscriptionJSON, label: string): Promise<{ id: string }> =>
        (await api().post("/notifications/push/subscriptions", { subscription, label })).data,
    unsubscribe: (id: string) => api().delete(`/notifications/push/subscriptions/${id}`),
    test: (id: string) => api().post(`/notifications/push/subscriptions/${id}/test`),
};

/** When the list of notifications was last opened. */
export const seenAt = () => Number(localStorage.getItem(SEEN_KEY) ?? 0);
export const markSeen = () => localStorage.setItem(SEEN_KEY, String(Date.now()));

/** Why this device can't receive the notifications when the app is closed; null when it can. */
export function pushUnsupportedReason(): string | null {
    if (!window.isSecureContext) return "Il faut ouvrir Helix en HTTPS, avec un certificat accepté par l’appareil.";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return /iPhone|iPad/.test(navigator.userAgent)
            ? "Sur iPhone et iPad, ajoutez d’abord Helix à l’écran d’accueil (Partager → Sur l’écran d’accueil), puis ouvrez-le depuis l’icône."
            : "Ce navigateur ne reçoit pas les notifications des sites.";
    }
    return null;
}

/** "Chrome sur Android", "Safari sur iPhone"… to recognise the device in the list. */
export function deviceLabel(): string {
    const ua = navigator.userAgent;
    const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navigateur";
    const system = /Android/.test(ua) ? "Android" : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return system ? `${browser} sur ${system}` : browser;
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
    const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

const registration = () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);

/** The id of this device on the server, when it receives the notifications. */
export async function currentSubscription(): Promise<string | null> {
    if (pushUnsupportedReason()) return null;
    const id = localStorage.getItem(SUBSCRIPTION_KEY);
    if (!id) return null;
    const reg = await navigator.serviceWorker.getRegistration(`${import.meta.env.BASE_URL}`);
    const subscription = await reg?.pushManager.getSubscription();
    return subscription ? id : null;
}

/** Asks the permission, subscribes this device and tells the server. */
export async function enablePush(): Promise<string> {
    const unsupported = pushUnsupportedReason();
    if (unsupported) throw new Error(unsupported);
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
        throw new Error("Les notifications sont refusées pour Helix sur cet appareil : autorisez-les dans les réglages du navigateur.");
    }
    const server = await notificationsApi.push();
    if (!server.available || !server.publicKey) throw new Error(server.reason ?? "Le serveur n’envoie pas de notifications.");

    const reg = await registration();
    await navigator.serviceWorker.ready;
    const key = keyBytes(server.publicKey);
    let subscription = await reg.pushManager.getSubscription();
    // Made with other keys (the server's keys changed): made again.
    const sameKey = (() => {
        const current = subscription?.options.applicationServerKey;
        if (!current) return false;
        const bytes = new Uint8Array(current);
        return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
    })();
    if (subscription && !sameKey) {
        await subscription.unsubscribe();
        subscription = null;
    }
    try {
        subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (error: any) {
        // The browser's messages are in English and technical.
        throw new Error(error?.name === "NotAllowedError"
            ? "Le navigateur refuse les notifications pour Helix (navigation privée, ou notifications bloquées dans ses réglages)."
            : "Le service de notifications du navigateur ne répond pas : réessayez plus tard.");
    }
    const { id } = await notificationsApi.subscribe(subscription.toJSON(), deviceLabel());
    localStorage.setItem(SUBSCRIPTION_KEY, id);
    return id;
}

export async function disablePush(): Promise<void> {
    const id = localStorage.getItem(SUBSCRIPTION_KEY);
    const reg = await navigator.serviceWorker?.getRegistration(`${import.meta.env.BASE_URL}`);
    const subscription = await reg?.pushManager.getSubscription();
    await subscription?.unsubscribe();
    if (id) await notificationsApi.unsubscribe(id).catch(() => undefined);
    localStorage.removeItem(SUBSCRIPTION_KEY);
}
