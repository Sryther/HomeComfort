import * as net from "net";

import { AnswerBuffer, commandSender, EscVpNetError, EscVpNetFailure, Send } from "./EscVp21";

export { EscVpNetError };
export type { EscVpNetFailure, Send };

/**
 * ESC/VP.net: the network protocol of Epson projectors (TCP port 3629). The
 * client opens it with a 16-byte header, the projector answers with the same
 * header and a status; the connection then carries ESC/VP21 commands, in ASCII,
 * ended by a carriage return. The projector ends each answer with ":" (ready
 * for the next command); "ERR" means it refused the command (unknown, or not
 * possible now, e.g. while warming up or in standby).
 *
 *   header: "ESC/VP.net" | version 0x10 | type 0x03 (CONNECT) | 0x00 0x00 | status | number of headers
 *   password header (18 bytes): 0x01 (password) | 0x01 (plain text) | 16 bytes, padded with 0x00
 */

const SCOPE = "ESCVPNET";
export const ESCVPNET_PORT = 3629;

const IDENTIFIER = Buffer.from("ESC/VP.net", "ascii");
const VERSION = 0x10;
const CONNECT = 0x03;

/** Status of the answer to the header. */
const STATUS: Record<number, string> = {
    0x20: "OK",
    0x40: "requête refusée",
    0x41: "mot de passe requis",
    0x43: "mot de passe incorrect",
    0x45: "connexion non autorisée",
    0x53: "occupé (une autre application est connectée)",
    0x55: "version du protocole non prise en charge",
};

export interface EscVpNetTarget {
    host: string;
    port?: number;
    password?: string;
    /** For the messages. */
    name: string;
}

export function connectHeader(password?: string): Buffer {
    const header = Buffer.alloc(16);
    IDENTIFIER.copy(header, 0);
    header[10] = VERSION;
    header[11] = CONNECT;
    header[15] = password ? 1 : 0;
    if (!password) return header;
    const extra = Buffer.alloc(18);
    extra[0] = 0x01;
    extra[1] = 0x01;
    Buffer.from(password, "latin1").subarray(0, 16).copy(extra, 2);
    return Buffer.concat([header, extra]);
}

/** A projector accepts one connection at a time: the sessions to an address wait for each other. */
const queues = new Map<string, Promise<unknown>>();
/** Addresses with a session in progress, and since when. */
const busySince = new Map<string, number>();

const BUSY_RETRIES = [500, 1500, 3000];

export const keyOf = (target: EscVpNetTarget) => `${target.host}:${target.port ?? ESCVPNET_PORT}`;
export const isBusy = (target: EscVpNetTarget) => busySince.has(keyOf(target));

/**
 * Opens a session, runs `work` with it, then closes it. The sessions to the
 * same projector run one after the other.
 */
export function session<T>(target: EscVpNetTarget, work: (send: Send) => Promise<T>, connectTimeoutMs = 5000): Promise<T> {
    const key = keyOf(target);
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(async () => {
        busySince.set(key, Date.now());
        try {
            // Busy: the previous connection is not released yet, or another application drives it.
            for (let attempt = 0; ; attempt++) {
                try {
                    return await openAndRun(target, work, connectTimeoutMs);
                } catch (error) {
                    if (!(error instanceof EscVpNetError && error.failure === "busy") || attempt >= BUSY_RETRIES.length) throw error;
                    await new Promise((resolve) => setTimeout(resolve, BUSY_RETRIES[attempt]));
                }
            }
        } finally {
            busySince.delete(key);
        }
    });
    const tail = run.catch(() => undefined);
    queues.set(key, tail);
    tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return run;
}

function openAndRun<T>(target: EscVpNetTarget, work: (send: Send) => Promise<T>, connectTimeoutMs: number): Promise<T> {
    const port = target.port ?? ESCVPNET_PORT;
    return new Promise<T>((resolve, reject) => {
        const socket = net.connect({ host: target.host, port });
        const answers = new AnswerBuffer((what) => new EscVpNetError("timeout", `« ${target.name} » ne répond pas (${what}).`, 504));
        const take = answers.take.bind(answers);

        socket.setNoDelay(true);
        socket.on("data", (chunk) => answers.push(chunk));
        socket.on("error", (error) => answers.fail(error));
        socket.on("close", () => answers.fail(new EscVpNetError("refused", `« ${target.name} » a fermé la connexion.`), { keepFirst: true }));

        const send = commandSender((text) => socket.write(text, "ascii"), answers, target.name, SCOPE, target.host);

        /** Ends the connection and waits until it is closed (1 s at most). */
        const closeSocket = () => new Promise<void>((done) => {
            if (socket.destroyed) return done();
            const timer = setTimeout(() => { socket.destroy(); done(); }, 1000);
            socket.once("close", () => { clearTimeout(timer); done(); });
            socket.end();
        });

        const connectTimer = setTimeout(() => socket.destroy(Object.assign(new Error(`ETIMEDOUT ${target.host}:${port}`), { code: "ETIMEDOUT" })), connectTimeoutMs);
        socket.once("connect", async () => {
            clearTimeout(connectTimer);
            try {
                socket.write(connectHeader(target.password));
                const reply = await take((b) => (b.length >= 16 ? 16 : 0), connectTimeoutMs, "connexion");
                if (!reply.subarray(0, 10).equals(IDENTIFIER)) {
                    throw new EscVpNetError("protocol", `« ${target.name} » ne parle pas ESC/VP.net sur le port ${port}.`);
                }
                const status = reply[14];
                if (status !== 0x20) {
                    const failure: EscVpNetFailure = status === 0x41 || status === 0x43 ? "password" : status === 0x53 ? "busy" : "refused";
                    const hint = status === 0x41
                        ? " Renseignez son « Monitor Password » dans Helix (il se définit dans Epson Web Control)."
                        : status === 0x43 ? " Vérifiez le « Monitor Password » enregistré dans Helix, et que « Communication par commandes » est sur « Compatible » dans les réglages réseau du projecteur."
                        : failure === "busy" ? " Fermez l’autre application qui le pilote et réessayez." : " Vérifiez que « Communication par commandes » est sur « Compatible » dans les réglages réseau du projecteur.";
                    throw new EscVpNetError(failure, `« ${target.name} » refuse la connexion : ${STATUS[status] ?? `état 0x${status.toString(16)}`}.${hint}`, failure === "password" ? 401 : 502);
                }
                const result = await work(send);
                await closeSocket();
                resolve(result);
            } catch (error) {
                await closeSocket();
                reject(error);
            }
        });
        socket.once("error", (error) => { clearTimeout(connectTimer); reject(error); });
    });
}
