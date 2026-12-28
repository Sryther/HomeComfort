/* Helix service worker: shows the notifications sent by the server (Web Push)
 * when the app is closed, and opens the app when one is touched. No cache. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = { body: event.data ? event.data.text() : "" };
    }
    event.waitUntil((async () => {
        // The app shown on screen tells it itself (in a message at the top).
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        if (windows.some((client) => client.visibilityState === "visible")) return;
        await self.registration.showNotification(payload.title || "Helix", {
            body: payload.body || "",
            tag: payload.tag,
            renotify: !!payload.tag,
            icon: "logo192.png",
            badge: "logo-maskable-192.png",
            data: { url: payload.url || "#/home" },
        });
    })());
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const target = new URL(event.notification.data?.url || "#/home", self.registration.scope).href;
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of windows) {
            if (client.url.startsWith(self.registration.scope)) {
                await client.focus();
                if ("navigate" in client) await client.navigate(target).catch(() => undefined);
                return;
            }
        }
        await self.clients.openWindow(target);
    })());
});
