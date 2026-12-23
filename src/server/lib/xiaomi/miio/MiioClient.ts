import crypto from "node:crypto";
import dgram from "node:dgram";

/**
 * Client of the miIO local protocol, spoken by the Xiaomi devices (and the
 * Roborock and Dreame robots sold by Xiaomi) on UDP port 54321.
 *
 * A packet is a 32-byte header followed by the AES-128-CBC encrypted JSON
 * command:
 *   0  magic 0x2131 · 2 length · 4 unknown (0) · 8 device id · 12 stamp
 *   16 checksum: md5(header with the token in place of the checksum + payload)
 * key = md5(token), iv = md5(key + token). A "hello" (header full of 0xff)
 * makes the device answer with its id and its clock (stamp), which the next
 * packets must follow.
 *
 * The robots answer one request at a time: the requests to a device are sent
 * one after the other.
 */

export const MIIO_PORT = 54321;
const MAGIC = 0x2131;
const HEADER_LENGTH = 32;

/** An error answered by the device: `{ error: { code, message } }`. */
export class MiioError extends Error {
    constructor(public readonly code: number, message: string, public readonly method: string) {
        super(`${method}: ${message} (${code})`);
        this.name = "MiioError";
    }
}

/** The device did not answer. */
export class MiioTimeoutError extends Error {
    constructor(public readonly address: string, what: string) {
        super(`${address} did not answer (${what})`);
        this.name = "MiioTimeoutError";
    }
}

/**
 * The device answers the handshake but not the commands: it drops the packets
 * whose checksum is wrong, so the token is most likely wrong.
 */
export class MiioTokenError extends Error {
    constructor(public readonly address: string) {
        super(`${address} answers but ignores the commands: is the token right?`);
        this.name = "MiioTokenError";
    }
}

export interface MiioOptions {
    /** Time to wait for an answer, in ms. */
    timeout?: number;
    /** Attempts after a timeout. */
    retries?: number;
    port?: number;
}

/** "Busy" or "message id already used" errors: worth another try. */
const RECOVERABLE_ERRORS = [-9999, -30001, -30012];

const HELLO = Buffer.from("21310020ffffffffffffffffffffffffffffffffffffffffffffffffffffffff", "hex");

const md5 = (...parts: Buffer[]) => crypto.createHash("md5").update(Buffer.concat(parts)).digest();

export class MiioClient {
    private readonly token: Buffer;
    private readonly key: Buffer;
    private readonly iv: Buffer;
    private readonly timeout: number;
    private readonly retries: number;
    private readonly port: number;

    private deviceId = 0;
    /** Clock of the device, and when it was read. */
    private stamp = 0;
    private stampAt = 0;
    private nextId = Math.floor(Math.random() * 1000) + 1;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(public readonly address: string, token: string, options: MiioOptions = {}) {
        if (!/^[0-9a-fA-F]{32}$/.test(token ?? "")) throw new Error("The token must be 32 hexadecimal characters.");
        this.token = Buffer.from(token, "hex");
        this.key = md5(this.token);
        this.iv = md5(this.key, this.token);
        this.timeout = options.timeout ?? 3000;
        this.retries = options.retries ?? 2;
        this.port = options.port ?? MIIO_PORT;
    }

    /** Id of the device (its "did" in the Xiaomi cloud), known after the first exchange. */
    get id(): string | undefined {
        return this.deviceId ? String(this.deviceId) : undefined;
    }

    /** Sends a command and gives its result. */
    call<T = any>(method: string, params: unknown = []): Promise<T> {
        const run = () => this.send<T>(method, params);
        const result = this.queue.then(run, run);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private async send<T>(method: string, params: unknown): Promise<T> {
        let lastError: unknown;
        let handshakes = 0;
        let commandTimeouts = 0;
        for (let attempt = 0; attempt <= this.retries; attempt++) {
            try {
                // A handshake before the first request, and again after a failure.
                if (!this.stampAt || attempt > 0) {
                    await this.handshake();
                    handshakes++;
                }
                const id = this.takeId();
                const answer = await this.exchange(this.encode({ id, method, params }), (packet) => {
                    const message = this.decode(packet);
                    return message && message.id === id ? message : undefined;
                }, method);
                if (answer.error) {
                    const code = Number(answer.error.code);
                    if (RECOVERABLE_ERRORS.includes(code)) {
                        // The id may have been used already: jump ahead.
                        this.nextId += 100;
                        lastError = new MiioError(code, String(answer.error.message ?? "error"), method);
                        continue;
                    }
                    throw new MiioError(code, String(answer.error.message ?? "error"), method);
                }
                return answer.result as T;
            } catch (error) {
                if (error instanceof MiioError) throw error;
                if (error instanceof MiioTimeoutError && error.message.endsWith(`(${method})`)) commandTimeouts++;
                lastError = error;
            }
        }
        if (handshakes > 0 && commandTimeouts > 0 && commandTimeouts >= handshakes) throw new MiioTokenError(this.address);
        throw lastError;
    }

    /** Reads the id and the clock of the device. */
    async handshake(): Promise<void> {
        await this.exchange(HELLO, (packet) => {
            if (packet.length < HEADER_LENGTH || packet.readUInt16BE(0) !== MAGIC) return undefined;
            this.deviceId = packet.readUInt32BE(8);
            this.stamp = packet.readUInt32BE(12);
            this.stampAt = Date.now();
            return true;
        }, "handshake");
    }

    private takeId(): number {
        this.nextId = this.nextId >= 9999 ? 1 : this.nextId + 1;
        return this.nextId;
    }

    /** Sends a packet and waits for the first answer that `accept` takes. */
    private exchange<T>(packet: Buffer, accept: (answer: Buffer) => T | undefined, what: string): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const socket = dgram.createSocket("udp4");
            const done = (error: Error | null, value?: T) => {
                clearTimeout(timer);
                socket.close();
                if (error) reject(error); else resolve(value as T);
            };
            const timer = setTimeout(() => done(new MiioTimeoutError(this.address, what)), this.timeout);
            socket.on("error", (error) => done(error));
            socket.on("message", (message) => {
                try {
                    const value = accept(message);
                    if (value !== undefined) done(null, value);
                } catch (error) {
                    done(error as Error);
                }
            });
            socket.send(packet, this.port, this.address, (error) => { if (error) done(error); });
        });
    }

    private encode(message: object): Buffer {
        const cipher = crypto.createCipheriv("aes-128-cbc", this.key, this.iv);
        const payload = Buffer.concat([cipher.update(JSON.stringify(message), "utf8"), cipher.final()]);
        const header = Buffer.alloc(HEADER_LENGTH);
        header.writeUInt16BE(MAGIC, 0);
        header.writeUInt16BE(HEADER_LENGTH + payload.length, 2);
        header.writeUInt32BE(0, 4);
        header.writeUInt32BE(this.deviceId, 8);
        // The clock of the device, moved on by the time since the handshake.
        header.writeUInt32BE((this.stamp + Math.floor((Date.now() - this.stampAt) / 1000)) >>> 0, 12);
        this.token.copy(header, 16);
        md5(header, payload).copy(header, 16);
        return Buffer.concat([header, payload]);
    }

    /** The JSON message of an answer; undefined for a packet that is not one. */
    private decode(packet: Buffer): any {
        if (packet.length <= HEADER_LENGTH || packet.readUInt16BE(0) !== MAGIC) return undefined;
        const header = Buffer.from(packet.subarray(0, HEADER_LENGTH));
        const payload = packet.subarray(HEADER_LENGTH, packet.readUInt16BE(2));
        const checksum = Buffer.from(header.subarray(16, 32));
        this.token.copy(header, 16);
        if (!md5(header, payload).equals(checksum)) throw new Error(`${this.address}: wrong checksum, is the token right?`);
        const stamp = packet.readUInt32BE(12);
        if (stamp > 0) {
            this.stamp = stamp;
            this.stampAt = Date.now();
        }
        const decipher = crypto.createDecipheriv("aes-128-cbc", this.key, this.iv);
        const text = Buffer.concat([decipher.update(payload), decipher.final()]).toString("utf8").replace(/\0+$/, "");
        return JSON.parse(text);
    }
}

export interface DiscoveredDevice {
    address: string;
    deviceId: number;
    /** Only given by old devices that are not paired yet. */
    token?: string;
}

/** Looks for miIO devices on the local network (a "hello" broadcast). */
export function discover(timeout = 3000, broadcast = "255.255.255.255"): Promise<DiscoveredDevice[]> {
    return new Promise((resolve, reject) => {
        const found = new Map<string, DiscoveredDevice>();
        const socket = dgram.createSocket("udp4");
        socket.on("error", (error) => { socket.close(); reject(error); });
        socket.on("message", (packet, remote) => {
            if (packet.length !== HEADER_LENGTH || packet.readUInt16BE(0) !== MAGIC) return;
            const token = packet.subarray(16, 32).toString("hex");
            found.set(remote.address, {
                address: remote.address,
                deviceId: packet.readUInt32BE(8),
                ...(/^(0{32}|f{32})$/.test(token) ? {} : { token }),
            });
        });
        socket.bind(() => {
            socket.setBroadcast(true);
            const hello = () => socket.send(HELLO, MIIO_PORT, broadcast);
            hello();
            const again = setInterval(hello, 1000);
            setTimeout(() => {
                clearInterval(again);
                socket.close();
                resolve([...found.values()]);
            }, timeout);
        });
    });
}
