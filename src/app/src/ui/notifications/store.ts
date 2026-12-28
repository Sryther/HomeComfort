import { useSyncExternalStore } from "react";
import { toast } from "react-toastify";

import { live, LiveNotification } from "../../live/live";
import { AppNotification, notificationsApi, seenAt } from "../../live/notifications";

/**
 * The notifications shown in the app: the latest ones read once, then the ones
 * pushed by the server (live stream), each also shown as a message at the top.
 */

let items: AppNotification[] = [];
let lastSeen = seenAt();
let started = false;
const listeners = new Set<() => void>();
let snapshot = { items, unread: 0 };

const update = () => {
    snapshot = { items, unread: items.filter((n) => n.at > lastSeen).length };
    listeners.forEach((l) => l());
};

function add(notification: AppNotification) {
    if (items.some((n) => n.id === notification.id)) return;
    items = [notification, ...items].sort((a, b) => b.at - a.at).slice(0, 50);
    update();
}

const TOAST = { error: toast.error, warning: toast.warning, success: toast.success, info: toast.info } as const;

function start() {
    if (started) return;
    started = true;
    notificationsApi.list().then((list) => {
        items = [...list, ...items.filter((n) => !list.some((l) => l.id === n.id))].sort((a, b) => b.at - a.at).slice(0, 50);
        update();
    }).catch(() => undefined);
    live.onNotification((notification: LiveNotification) => {
        const known = items.some((n) => n.id === notification.id);
        add(notification as AppNotification);
        if (!known) {
            (TOAST[notification.severity ?? "info"] ?? toast.info)(`${notification.title}\n${notification.body}`, {
                autoClose: notification.severity === "error" ? false : 8000,
                toastId: notification.id,
                style: { whiteSpace: "pre-line" },
            });
        }
    });
}

export function markAllSeen() {
    lastSeen = Date.now();
    localStorage.setItem("helix.notifications.seenAt", String(lastSeen));
    update();
}

export function useNotifications() {
    start();
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }, () => snapshot);
}

/** Started with the app, so that the messages show on every page. */
export function startNotifications() {
    start();
}
