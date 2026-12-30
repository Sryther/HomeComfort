import { HttpError } from "../../api/errors";
import { log } from "../../logger";

/**
 * ESC/VP21: the commands of Epson projectors, in ASCII, ended by a carriage
 * return; the projector ends each answer with ":" (ready for the next command),
 * and answers "ERR" to a command it refuses. The same over the network
 * (ESC/VP.net, after its header) and over the RS-232 port: only the transport
 * changes.
 */

export type EscVpNetFailure = "password" | "busy" | "refused" | "protocol" | "command" | "timeout";

/** The projector answered, but not as hoped. */
export class EscVpNetError extends HttpError {
    constructor(readonly failure: EscVpNetFailure, message: string, status = 502) {
        super(status, message);
        this.name = "EscVpNetError";
    }
}

/** Sends a command and gives the answer without the final ":" ("PWR=01", or "" for a plain ":"). */
export type Send = (command: string, timeoutMs?: number) => Promise<string>;

/** The answers received from the projector, read as they come (either transport). */
export class AnswerBuffer {
    private buffer = Buffer.alloc(0);
    private waiter: ((error?: Error) => void) | null = null;
    private closed: Error | null = null;

    constructor(private readonly timeoutError: (what: string) => Error) {}

    push(chunk: Buffer) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        this.wake();
    }

    /** The transport failed (`error`) or ended: what is waited for fails. */
    fail(error: Error, { keepFirst = false } = {}) {
        if (!keepFirst || !this.closed) this.closed = error;
        this.wake(error);
    }

    /** Drops what was received and not read yet (noise before the first command). */
    clear() {
        this.buffer = Buffer.alloc(0);
    }

    private wake(error?: Error) {
        const waiter = this.waiter;
        this.waiter = null;
        waiter?.(error);
    }

    /** Waits until `ready(buffer)` gives a length to take, or the time is up. */
    take(ready: (buffer: Buffer) => number, timeoutMs: number, what: string): Promise<Buffer> {
        return new Promise<Buffer>((done, fail) => {
            const timer = setTimeout(() => { this.waiter = null; fail(this.timeoutError(what)); }, timeoutMs);
            const check = (error?: Error) => {
                const length = ready(this.buffer);
                if (length > 0) {
                    clearTimeout(timer);
                    const part = this.buffer.subarray(0, length);
                    this.buffer = this.buffer.subarray(length);
                    return done(part);
                }
                if (error || this.closed) { clearTimeout(timer); return fail(error ?? this.closed); }
                this.waiter = check;
            };
            check();
        });
    }
}

/** Sends ESC/VP21 commands through `write`, and reads their answers from `answers`. */
export function commandSender(write: (text: string) => void, answers: AnswerBuffer, name: string, scope: string, where: string): Send {
    return async (command, timeoutMs = 5000) => {
        log.debug(scope, `${where} ← ${command || "(retour chariot)"}`);
        write(`${command}\r`);
        const raw = await answers.take((b) => { const at = b.indexOf(0x3a); return at >= 0 ? at + 1 : 0; }, timeoutMs, command || "synchronisation");
        const answer = raw.toString("ascii").replace(/:$/, "").replace(/[\r\n\0]+/g, " ").trim();
        log.debug(scope, `${where} → ${answer || ":"}`);
        if (answer === "ERR") throw new EscVpNetError("command", `« ${name} » a refusé la commande ${command}.`, 409);
        return answer;
    };
}
