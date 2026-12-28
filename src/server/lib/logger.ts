// src/server/lib/logger.ts
/**
 * The server's single journal: one line per entry,
 * `2026-12-28T19:52:16Z [INFO] [scope] message`, and the error (its stack) or
 * the extra value on the next lines.
 *
 * LOG_LEVEL (DEBUG, INFO, WARN, ERROR; INFO by default) hides the entries
 * below it. WARN and ERROR go to stderr, the others to stdout. The errors
 * answered to the app are written by `sendError` (lib/api/errors.ts), once,
 * with a reference the app can show.
 */
export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";

const ORDER: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 };

const threshold = (): number => ORDER[(process.env.LOG_LEVEL ?? "").toUpperCase() as LogLevel] ?? ORDER.INFO;

function ts(): string {
    // ISO, without the milliseconds.
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The extra value as text: the stack of an error, or the value as JSON. */
function describe(extra: unknown): string {
    if (extra instanceof Error) {
        const code = (extra as any).code ? ` (${(extra as any).code})` : "";
        return extra.stack ? `${extra.stack}${code}` : `${extra.name}: ${extra.message}${code}`;
    }
    if (typeof extra === "string") return extra;
    try {
        return JSON.stringify(extra);
    } catch {
        return String(extra);
    }
}

function base(level: LogLevel, scope: string, message: string, extra?: unknown) {
    if (ORDER[level] < threshold()) return;
    let line = `${ts()} [${level}] [${scope}] ${message}`;
    if (extra !== undefined) line += `\n${describe(extra)}`;
    // eslint-disable-next-line no-console
    (ORDER[level] >= ORDER.WARN ? console.error : console.log)(line);
}

export const log = {
    debug: (scope: string, message: string, extra?: unknown) => base("DEBUG", scope, message, extra),
    info: (scope: string, message: string, extra?: unknown) => base("INFO", scope, message, extra),
    warn: (scope: string, message: string, extra?: unknown) => base("WARN", scope, message, extra),
    error: (scope: string, message: string, extra?: unknown) => base("ERROR", scope, message, extra),
    /** Whether DEBUG entries are written. */
    debugEnabled: () => ORDER.DEBUG >= threshold(),
};
