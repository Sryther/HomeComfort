import { SerialPort } from "serialport";

import { SerialPortError } from "../../serial/Serial";
import { AnswerBuffer, commandSender } from "./EscVp21";
import { EscVpNetError, Send } from "./EscVpNet";

/**
 * ESC/VP21 over the RS-232 port of an Epson projector (through a USB adapter on
 * the server): 9600 bauds, 8 data bits, no parity, 1 stop bit, no flow control.
 * No header nor password, unlike the network: the session starts with a bare
 * carriage return, answered by ":" once the projector is ready.
 */

const SCOPE = "ESCVP21";
export const ESCVP_SERIAL_BAUD_RATE = 9600;

export interface EscVpSerialTarget {
    serialPortPath: string;
    baudRate?: number;
    /** For the messages. */
    name: string;
}

/** A port is opened by one session at a time: the sessions on a port wait for each other. */
const queues = new Map<string, Promise<unknown>>();
const busy = new Set<string>();

export const isSerialBusy = (target: EscVpSerialTarget) => busy.has(target.serialPortPath);

/** Opens the port, runs `work` with it, then closes it. */
export function serialSession<T>(target: EscVpSerialTarget, work: (send: Send) => Promise<T>): Promise<T> {
    const key = target.serialPortPath;
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(async () => {
        busy.add(key);
        try {
            return await openAndRun(target, work);
        } finally {
            busy.delete(key);
        }
    });
    const tail = run.catch(() => undefined);
    queues.set(key, tail);
    tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return run;
}

function openAndRun<T>(target: EscVpSerialTarget, work: (send: Send) => Promise<T>): Promise<T> {
    const path = target.serialPortPath;
    const baudRate = target.baudRate ?? ESCVP_SERIAL_BAUD_RATE;
    return new Promise<T>((resolve, reject) => {
        const port = new SerialPort({ path, baudRate, dataBits: 8, parity: "none", stopBits: 1, rtscts: false, autoOpen: false });
        const answers = new AnswerBuffer((what) => new EscVpNetError("timeout",
            `« ${target.name} » ne répond pas sur le port série ${path} (${what}) : vérifiez le câble RS-232 (croisé), et que le projecteur est branché sur le secteur.`, 504));
        port.on("data", (chunk: Buffer) => answers.push(chunk));
        port.on("error", (error) => answers.fail(new SerialPortError(path, "Port série", error)));
        port.on("close", () => answers.fail(new SerialPortError(path, "Port série", "fermé"), { keepFirst: true }));

        const closePort = () => new Promise<void>((done) => {
            if (!port.isOpen) return done();
            port.close(() => done());
        });

        port.open(async (error) => {
            if (error) return reject(new SerialPortError(path, "Port série", error));
            const send = commandSender((text) => port.write(text, "ascii"), answers, target.name, SCOPE, path);
            try {
                // Synchronizes: what was left on the line is dropped, then a bare CR is answered by ":".
                answers.clear();
                await send("", 3000);
                const result = await work(send);
                await closePort();
                resolve(result);
            } catch (failure) {
                await closePort();
                reject(failure);
            }
        });
    });
}
