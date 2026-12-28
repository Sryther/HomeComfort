import _ from "lodash";

/**
 * The live states pushed by the server (Server-Sent Events, GET /api/live):
 * one connection for the whole app, which follows the topics of the cards
 * shown (the GET routes that give their state). When the stream can't be
 * opened, `available()` turns false and the cards read their state themselves.
 */

export interface LiveState {
    topic: string;
    ok: boolean;
    status: number;
    data?: unknown;
    message?: string;
    at: number;
}

export interface LiveNotification {
    id: string;
    kind: string;
    title: string;
    body: string;
    deviceId?: string;
    severity?: "info" | "success" | "warning" | "error";
    at: number;
}

type StateListener = (state: LiveState) => void;
type NotificationListener = (notification: LiveNotification) => void;
type StatusListener = (available: boolean) => void;

const API_HOST = import.meta.env.VITE_API_HOST;
const apiBase = () => `${_.isNil(API_HOST) ? document.location.origin.replace(/:[0-9]+/g, "") : API_HOST}/api`;

/** Failures in a row (without the stream ever opening) before the cards read by themselves. */
const MAX_FAILURES = 3;

class LiveClient {
    private source: EventSource | null = null;
    private readonly topics = new Map<string, Set<StateListener>>();
    private readonly last = new Map<string, LiveState>();
    private readonly notificationListeners = new Set<NotificationListener>();
    private readonly statusListeners = new Set<StatusListener>();
    private connected = "";
    private failures = 0;
    private everOpened = false;
    private isAvailable = typeof window !== "undefined" && "EventSource" in window;
    private reconnectTimer?: ReturnType<typeof setTimeout>;

    constructor() {
        if (typeof document === "undefined") return;
        // No stream while the page is hidden (phone in the pocket): the server stops reading.
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) this.close();
            else this.schedule(0);
        });
    }

    available() {
        return this.isAvailable;
    }

    onStatus(listener: StatusListener) {
        this.statusListeners.add(listener);
        return () => { this.statusListeners.delete(listener); };
    }

    /** Follows a topic; the last state known is given at once. */
    subscribe(topic: string, listener: StateListener) {
        let listeners = this.topics.get(topic);
        if (!listeners) {
            listeners = new Set();
            this.topics.set(topic, listeners);
        }
        listeners.add(listener);
        const last = this.last.get(topic);
        if (last) listener(last);
        this.schedule();
        return () => {
            listeners!.delete(listener);
            if (listeners!.size === 0) this.topics.delete(topic);
            this.schedule();
        };
    }

    /** The notifications (end of cleaning, robot error…): the stream is opened even with no topic. */
    onNotification(listener: NotificationListener) {
        this.notificationListeners.add(listener);
        // A little later: the cards of the page are mounted by then (one connection instead of two).
        this.schedule(600);
        return () => {
            this.notificationListeners.delete(listener);
            this.schedule();
        };
    }

    /** Reconnects with the new list of topics, once the cards of the page are mounted. */
    private schedule(delay = 150) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
    }

    private wanted() {
        return [...this.topics.keys()].sort().join(",");
    }

    private connect() {
        if (!this.isAvailable || document.hidden) return;
        const wanted = this.wanted();
        if (this.source && this.connected === wanted && this.source.readyState !== EventSource.CLOSED) return;
        this.close();
        if (!wanted && this.notificationListeners.size === 0) return;

        const source = new EventSource(`${apiBase()}/live?topics=${encodeURIComponent(wanted)}`);
        this.source = source;
        this.connected = wanted;
        source.addEventListener("open", () => {
            this.failures = 0;
            this.everOpened = true;
            this.setAvailable(true);
        });
        source.addEventListener("state", (event) => {
            const state = JSON.parse((event as MessageEvent).data) as LiveState;
            this.last.set(state.topic, state);
            this.topics.get(state.topic)?.forEach((listener) => listener(state));
        });
        source.addEventListener("notification", (event) => {
            const notification = JSON.parse((event as MessageEvent).data) as LiveNotification;
            this.notificationListeners.forEach((listener) => listener(notification));
        });
        source.addEventListener("error", () => {
            // The browser tries again by itself (retry: 3 s), unless the server refused the stream.
            if (source.readyState === EventSource.CLOSED || !this.everOpened) {
                this.failures++;
                // Refused at once (404 of an older server): no need to wait to read by themselves.
                const refused = source.readyState === EventSource.CLOSED && !this.everOpened;
                if ((refused || this.failures >= MAX_FAILURES) && !this.everOpened) {
                    // An older server, or a proxy that does not let the stream through.
                    this.close();
                    this.setAvailable(false);
                    // Tried again in a minute.
                    this.reconnectTimer = setTimeout(() => { this.failures = 0; this.isAvailable = true; this.connect(); }, 60_000);
                } else if (source.readyState === EventSource.CLOSED) {
                    this.schedule(3000);
                }
            }
        });
    }

    private close() {
        this.source?.close();
        this.source = null;
        this.connected = "";
    }

    private setAvailable(value: boolean) {
        if (this.isAvailable === value) return;
        this.isAvailable = value;
        this.statusListeners.forEach((listener) => listener(value));
    }
}

export const live = new LiveClient();
