import { randomBytes } from "crypto";
import { NextFunction, Request, Response } from "express";
import { Schema } from "mongoose";

import { log } from "../logger";

/**
 * Errors answered to the app: a short message in French that says what went
 * wrong for the user (`{ message, ref }`); the technical detail (stack, code)
 * only goes to the journal, under the same reference.
 */

/** An error whose status and message can be shown as they are. */
export class HttpError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
        this.name = "HttpError";
    }
}

export interface ErrorBody {
    message: string;
    /** To find the entry in the journal. */
    ref?: string;
    /** For a validation error: the message of each field. */
    fields?: Record<string, string>;
}

/** Network errors of a device that doesn't answer. */
const UNREACHABLE = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "EHOSTDOWN", "ETIMEDOUT", "ECONNRESET", "ECONNABORTED", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "ESOCKETTIMEDOUT"]);

const textOf = (error: any): string => (typeof error === "string" ? error : String(error?.message ?? ""));

/** The title of a field of the schema, or its path. */
const titleOf = (path: string, schema?: Schema): string => {
    const options: any = schema?.path(path)?.options;
    return options?.title ?? path;
};

/** Message of a Mongoose validator, in French. */
function fieldMessage(err: any, schema?: Schema): string {
    const title = `« ${titleOf(err.path, schema)} »`;
    const props = err.properties ?? {};
    switch (err.kind) {
        case "required": return `${title} est obligatoire.`;
        case "min": return `${title} doit valoir au moins ${props.min}.`;
        case "max": return `${title} doit valoir au plus ${props.max}.`;
        case "minlength": return `${title} doit faire au moins ${props.minlength} caractères.`;
        case "maxlength": return `${title} doit faire au plus ${props.maxlength} caractères.`;
        case "enum": return `${title} n'accepte pas la valeur « ${err.value} ».`;
        case "regexp": return `${title} n'a pas le bon format.`;
        case "unique": return `${title} est déjà utilisé.`;
        default:
            if (err.name === "CastError") return `${title} n'a pas le bon type de valeur.`;
            // A custom validator gives its own message (written for the user).
            return err.message && !/^Path `/.test(err.message) && !/^Validator failed/.test(err.message) ? err.message : `${title} est invalide.`;
    }
}

/**
 * What to answer for an error: its status and a message for the user.
 * `fallback` says what could not be done (« Impossible de lire les plannings. »).
 */
export function describeError(error: any, fallback: string, schema?: Schema): { status: number } & ErrorBody {
    if (error instanceof HttpError) return { status: error.status, message: error.message };

    const name = String(error?.name ?? "");
    const code = String(error?.code ?? error?.cause?.code ?? "");
    const text = textOf(error);

    if (name === "ValidationError" && error?.errors) {
        const fields: Record<string, string> = {};
        for (const [path, err] of Object.entries<any>(error.errors)) fields[path] = fieldMessage({ ...err, path: err.path ?? path, kind: err.kind, properties: err.properties, name: err.name, message: err.message, value: err.value }, schema);
        const list = Object.values(fields);
        return { status: 400, message: list.length === 1 ? list[0] : `Certains champs sont invalides : ${list.join(" ")}`, fields };
    }
    if (name === "CastError") {
        return { status: 400, message: error.path === "_id" ? "Identifiant invalide." : `« ${titleOf(error.path, schema)} » n'a pas le bon type de valeur.` };
    }
    if (code === "11000" || error?.code === 11000) return { status: 409, message: "Cet élément existe déjà." };
    if (/^Mongo(ServerSelection|Network|NotConnected)/.test(name) || /buffering timed out/.test(text)) {
        return { status: 503, message: "La base de données est indisponible." };
    }
    // Body that is not JSON, too large… (express.json).
    if (error?.type === "entity.parse.failed") return { status: 400, message: "La requête contient du JSON invalide." };
    if (error?.type === "entity.too.large") return { status: 413, message: "La requête est trop volumineuse." };

    if (UNREACHABLE.has(code) || /\b(ECONNREFUSED|EHOSTUNREACH|ETIMEDOUT|ENETUNREACH|timed? ?out|timeout)\b/i.test(text)) {
        return { status: 502, message: `${fallback} L'appareil ne répond pas.` };
    }
    // Serial port (projection screen, video projector).
    if (name === "SerialPortError" || /SerialPort|cannot open|Port is not open/i.test(text)) {
        return { status: 502, message: `${fallback} Le port série est inaccessible (câble ou adaptateur débranché ?).` };
    }
    // An error with a client status (4xx) and a message meant for the user.
    const status = Number(error?.status ?? error?.statusCode);
    if (status >= 400 && status < 500 && error?.expose) return { status, message: fallback };

    return { status: 500, message: fallback };
}

/** Answers a message for the user (`{ message }`). */
export const reply = (res: Response, status: number, message: string): Response => res.status(status).json({ message } satisfies ErrorBody);

/** 404, with what was not found. */
export const notFound = (res: Response, message = "Élément introuvable."): Response => reply(res, 404, message);

/** 400, with what is wrong in the request. */
export const badRequest = (res: Response, message: string): Response => reply(res, 400, message);

/** A short reference, to find the error in the journal. */
const newRef = () => randomBytes(3).toString("hex");

/**
 * Writes the error in the journal (with its stack) and answers the message for
 * the user, with a reference. 4xx errors are written as warnings, without stack.
 */
export function sendError(res: Response, scope: string, error: any, fallback: string, schema?: Schema): Response {
    const { status, ...body } = describeError(error, fallback, schema);
    const ref = newRef();
    const request = res.req ? `${res.req.method} ${res.req.originalUrl} ` : "";
    if (status >= 500) {
        log.error(scope, `${request}-> ${status} ${fallback} [réf. ${ref}]`, error instanceof Error ? error : textOf(error) || error);
    } else {
        log.warn(scope, `${request}-> ${status} ${body.message} [réf. ${ref}]`);
    }
    if (res.headersSent) return res;
    return res.status(status).json({ ...body, ref } satisfies ErrorBody);
}

/** Last Express handler: errors thrown by a route or a middleware. */
export function errorHandler(error: any, _req: Request, res: Response, _next: NextFunction) {
    return sendError(res, "HTTP", error, "La requête a échoué.");
}

/** A route that does not exist. */
export function notFoundHandler(req: Request, res: Response) {
    log.warn("HTTP", `${req.method} ${req.originalUrl} -> 404 route inconnue`);
    return res.status(404).json({ message: "Cette adresse de l'API n'existe pas." } satisfies ErrorBody);
}
