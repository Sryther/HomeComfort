import { HttpError } from "../api/errors";

/**
 * The shutdown service of a computer: a small HTTP server on the computer that
 * answers `GET /status` and turns it off on `POST /shutdown`. With a token, both
 * requests carry `Authorization: Bearer <token>`.
 */
export interface ShutdownTarget {
    host: string;
    port: number;
    token?: string;
}

const STATUS_TIMEOUT_MS = 3_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;

const urlOf = ({ host, port }: ShutdownTarget, path: string) => `http://${host.includes(":") ? `[${host}]` : host}:${port}${path}`;
const where = ({ host, port }: ShutdownTarget) => (host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`);

async function call(target: ShutdownTarget, method: "GET" | "POST", path: string, timeoutMs: number): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json, text/plain, */*" };
    if (target.token) headers.Authorization = `Bearer ${target.token}`;
    // No redirect: the token goes to this address only.
    const response = await fetch(urlOf(target, path), { method, headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    // Only the status is read: nothing of the answer is passed on.
    await response.body?.cancel().catch(() => undefined);
    return response;
}

/** The error to show for an answer that is not a success. */
function refusal(target: ShutdownTarget, status: number, step: string): HttpError {
    if (status === 401 || status === 403) {
        return new HttpError(502, target.token
            ? `Le service d’arrêt a refusé le jeton (${status}) : vérifiez le jeton enregistré dans l’équipement.`
            : `Le service d’arrêt demande un jeton (${status}) : renseignez-le dans l’équipement.`);
    }
    if (status >= 300 && status < 400) return new HttpError(502, `Le service d’arrêt redirige ${step} (${status}) : Helix ne suit pas les redirections.`);
    return new HttpError(502, `Le service d’arrêt a répondu ${status} ${step}.`);
}

/** Checks that the service listens and accepts the token. */
export async function checkShutdownService(target: ShutdownTarget): Promise<void> {
    let response: Response;
    try {
        response = await call(target, "GET", "/status", STATUS_TIMEOUT_MS);
    } catch {
        throw new HttpError(503, `Le service d’arrêt ne répond pas sur ${where(target)} : vérifiez qu’il est lancé sur l’ordinateur et que le port est le bon.`);
    }
    if (!response.ok) throw refusal(target, response.status, "à GET /status");
}

/** Checks the service, then asks it to turn the computer off. */
export async function shutDown(target: ShutdownTarget): Promise<void> {
    await checkShutdownService(target);
    let response: Response;
    try {
        response = await call(target, "POST", "/shutdown", SHUTDOWN_TIMEOUT_MS);
    } catch {
        throw new HttpError(504, `Le service d’arrêt n’a pas confirmé l’arrêt (${where(target)}) : l’ordinateur s’éteint peut-être quand même.`);
    }
    if (!response.ok) throw refusal(target, response.status, "à POST /shutdown");
}
