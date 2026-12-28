import axios from "axios";
import { Request, Response } from "express";

import { log } from "../logger";

const SCOPE = "LIVE";

/**
 * States pushed to the app (Server-Sent Events, GET /api/live) in place of
 * every screen reading every device on its own.
 *
 * A topic is the address of a GET route of the API that gives a state
 * (`/air/daikin/<id>/information`…). While at least one screen follows it, the
 * server reads it itself at the pace of the topic and sends it to every screen
 * when it changes. An action on the device (POST, PUT… on its address) makes it
 * read again at once, so every screen sees the change.
 */

const ID = "[0-9a-f]{24}";

/** The topics that can be followed, and how often they are read. */
const RULES: { pattern: RegExp; interval: number }[] = [
    { pattern: new RegExp(`^/air/daikin/${ID}/information$`), interval: 5_000 },
    { pattern: new RegExp(`^/light/hue/bridge/${ID}/light/${ID}/state$`), interval: 5_000 },
    { pattern: new RegExp(`^/network/endpoints/${ID}/alive$`), interval: 5_000 },
    { pattern: new RegExp(`^/video-projector/(viewsonic|epson)/${ID}/(state|information)$`), interval: 10_000 },
    { pattern: new RegExp(`^/projection-screen/lumene/${ID}/position$`), interval: 10_000 },
    { pattern: new RegExp(`^/cleaning/roborocks/devices/${ID}/capabilities/state$`), interval: 10_000 },
    { pattern: new RegExp(`^/cleaning/roborocks/devices/${ID}/map\\?live=true$`), interval: 10_000 },
];

/** A device that does not answer is read again later: 15 s, 30 s, then every minute. */
const RETRY_DELAYS = [15_000, 30_000, 60_000];
/** A topic nobody follows any more is still read for a while (page changed, screen reconnecting). */
const IDLE_GRACE = 30_000;
/** A comment line, so that proxies and browsers keep the connection open. */
const HEARTBEAT = 25_000;
/** Most topics a screen can follow. */
const MAX_TOPICS = 100;

export const ruleOf = (topic: string) => RULES.find((rule) => rule.pattern.test(topic));

/** The device a route acts on: its address up to its last identifier. */
export const deviceOf = (path: string): string | null => {
    const match = path.match(new RegExp(`^(.*/${ID})(?:/|\\?|$)`));
    return match ? match[1] : null;
};

/** What is sent for a topic. */
export interface LiveState {
    topic: string;
    ok: boolean;
    status: number;
    data?: unknown;
    message?: string;
    at: number;
}

interface Client {
    id: number;
    res: Response;
    topics: Set<string>;
}

/** Where the server answers itself (set when it listens). */
let base = "";
export const setLocalBase = (url: string) => { base = url; };

const http = axios.create({ timeout: 60_000, validateStatus: () => true, headers: { helix: "self" } });

/** Reads a topic through the API itself (same answers, caches and errors as for the app). */
async function readTopic(topic: string): Promise<Omit<LiveState, "at">> {
    try {
        const answer = await http.get(`${base}/api${topic}`);
        if (answer.status < 400) return { topic, ok: true, status: answer.status, data: answer.data };
        const message = typeof answer.data?.message === "string" ? answer.data.message : undefined;
        return { topic, ok: false, status: answer.status, message };
    } catch (error: any) {
        log.warn(SCOPE, `Couldn't read ${topic}: ${error?.message ?? error}`);
        return { topic, ok: false, status: 0, message: "Le serveur Helix n’a pas pu lire cet équipement." };
    }
}

class Watcher {
    readonly clients = new Set<Client>();
    last: LiveState | null = null;
    private serialized = "";
    private timer?: NodeJS.Timeout;
    private idleTimer?: NodeJS.Timeout;
    private reading = false;
    private again = false;
    private failures = 0;
    private stopped = false;

    constructor(readonly topic: string, readonly interval: number, private readonly onStop: (w: Watcher) => void) {}

    add(client: Client) {
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
        this.clients.add(client);
        if (this.last) send(client, "state", this.last);
        if (!this.timer && !this.reading) void this.read();
    }

    remove(client: Client) {
        this.clients.delete(client);
        if (this.clients.size === 0 && !this.idleTimer) {
            this.idleTimer = setTimeout(() => this.stop(), IDLE_GRACE);
        }
    }

    /** Reads now (after an action), or once the current reading is done. */
    refresh() {
        if (this.reading) this.again = true;
        else void this.read();
    }

    stop() {
        this.stopped = true;
        clearTimeout(this.timer);
        clearTimeout(this.idleTimer);
        this.onStop(this);
    }

    private async read() {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.reading = true;
        const state = await readTopic(this.topic);
        this.reading = false;
        if (this.stopped) return;

        // A device that answers but changed nothing: nothing is sent.
        const serialized = JSON.stringify({ ok: state.ok, status: state.status, data: state.data, message: state.message });
        if (serialized !== this.serialized) {
            this.serialized = serialized;
            this.last = { ...state, at: Date.now() };
            for (const client of this.clients) send(client, "state", this.last);
        }

        let delay = this.interval;
        if (state.ok) this.failures = 0;
        else delay = RETRY_DELAYS[Math.min(this.failures++, RETRY_DELAYS.length - 1)];
        if (this.again) {
            this.again = false;
            delay = 0;
        }
        this.timer = setTimeout(() => void this.read(), delay);
    }
}

const watchers = new Map<string, Watcher>();
const clients = new Set<Client>();
let nextId = 1;

function send(client: Client, event: string, data: unknown) {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Sends an event to every screen connected (notifications…). */
export function broadcast(event: string, data: unknown) {
    for (const client of clients) send(client, event, data);
}

/** How many screens are connected. */
export const connectedClients = () => clients.size;

function watcherOf(topic: string): Watcher | null {
    let watcher = watchers.get(topic);
    if (!watcher) {
        const rule = ruleOf(topic);
        if (!rule) return null;
        watcher = new Watcher(topic, rule.interval, (w) => {
            if (watchers.get(w.topic) === w) watchers.delete(w.topic);
            log.debug(SCOPE, `Stopped reading ${w.topic}`);
        });
        watchers.set(topic, watcher);
        log.debug(SCOPE, `Reading ${topic} every ${rule.interval / 1000} s`);
    }
    return watcher;
}

/**
 * After an action on a device (a request that is not a GET, answered without
 * error): its topics are read again at once.
 */
export function deviceChanged(path: string) {
    const device = deviceOf(path.replace(/^\/api/, ""));
    if (!device) return;
    for (const watcher of watchers.values()) {
        if (watcher.topic.startsWith(`${device}/`) || watcher.topic.startsWith(`${device}?`)) watcher.refresh();
    }
}

/**
 * GET /api/live?topics=<topic>,<topic>…: the stream of the states of these
 * topics (`event: state`), and of the notifications (`event: notification`).
 * Unknown topics are left out (`event: hello` lists the ones followed).
 */
export function liveHandler(req: Request, res: Response) {
    const asked = String(req.query.topics ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    const topics = [...new Set(asked)].filter((topic) => ruleOf(topic)).slice(0, MAX_TOPICS);

    res.status(200).set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        // No buffering by a reverse proxy (nginx).
        "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    // Reconnect after 3 s when the connection is lost.
    res.write("retry: 3000\n\n");

    const client: Client = { id: nextId++, res, topics: new Set(topics) };
    clients.add(client);
    send(client, "hello", { topics, ignored: asked.filter((t) => !topics.includes(t)) });
    for (const topic of topics) watcherOf(topic)?.add(client);
    log.debug(SCOPE, `Screen ${client.id} connected (${topics.length} topics, ${clients.size} screens)`);

    const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT);
    req.on("close", () => {
        clearInterval(heartbeat);
        clients.delete(client);
        for (const topic of client.topics) watchers.get(topic)?.remove(client);
        log.debug(SCOPE, `Screen ${client.id} disconnected (${clients.size} screens)`);
    });
}
