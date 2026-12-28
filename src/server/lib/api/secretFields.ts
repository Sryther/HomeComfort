import mongoose, { Schema } from "mongoose";

import { log } from "../logger";
import { hasSecret, seal, unseal } from "../secrets";

/**
 * Device secrets (passwords, tokens), kept encrypted in the database with
 * HELIX_SECRET, and never sent back by the API.
 *
 * A field declared `secret: true` in a schema that uses this plugin:
 * - is encrypted when it is set (`doc.token = "…"`), stored as `sealed:<AES-GCM>`;
 * - is read in clear by the server's code (`doc.token`, through a getter);
 * - is replaced by SECRET_MASK in the JSON the API sends (the forms show a
 *   masked field); a client that sends SECRET_MASK back keeps the value as it is.
 * Without HELIX_SECRET, the values are kept as they are (and sealed at the next
 * start with it, see sealExistingSecrets).
 */

const SCOPE = "SECRETS";
export const SECRET_MASK = "••••••••";
const PREFIX = "sealed:";

const purposeOf = (path: string) => `device-secret:${path}`;
export const isSealed = (value: unknown): value is string => typeof value === "string" && value.startsWith(PREFIX);

/** The value to store. */
export function sealSecret(path: string, value: unknown): unknown {
    if (typeof value !== "string" || value === "" || isSealed(value) || !hasSecret()) return value;
    return PREFIX + seal(purposeOf(path), value);
}

/** The value in clear, or undefined if it cannot be read (HELIX_SECRET missing or changed). */
export function openSecret(path: string, value: unknown): unknown {
    if (!isSealed(value)) return value;
    try {
        return unseal(purposeOf(path), value.slice(PREFIX.length));
    } catch {
        warnOnce(path, "a device secret cannot be decrypted: HELIX_SECRET is missing or changed; enter it again in the device.");
        return undefined;
    }
}

const warned = new Set<string>();
function warnOnce(path: string, message: string) {
    if (warned.has(path)) return;
    warned.add(path);
    log.warn(SCOPE, `${path}: ${message}`);
}

/** The secret paths of a schema. */
export function secretPathsOf(schema: Schema): string[] {
    const paths: string[] = [];
    schema.eachPath((path: string, type: any) => { if (type.options?.secret === true) paths.push(path); });
    return paths;
}

/** Replaces the secrets of a plain object (JSON, saved configuration) by the mask. */
export function maskSecrets<T extends Record<string, any>>(schema: Schema, data: T): T {
    const copy: Record<string, any> = { ...data };
    for (const path of secretPathsOf(schema)) {
        if (copy[path] !== undefined && copy[path] !== null && copy[path] !== "") copy[path] = SECRET_MASK;
    }
    return copy as T;
}

export function secretFields(schema: Schema) {
    const paths = secretPathsOf(schema);
    for (const path of paths) {
        const type = schema.path(path) as any;
        type.set((value: unknown) => sealSecret(path, value));
        type.get((value: unknown) => openSecret(path, value));
        // The lengths are those of the value in clear, not of what is stored.
        const lengths = { minlength: type.options?.minLength ?? type.options?.minlength, maxlength: type.options?.maxLength ?? type.options?.maxlength };
        type.validators = type.validators.filter((v: any) => v.type !== "minlength" && v.type !== "maxlength");
        for (const [kind, limit] of Object.entries(lengths)) {
            if (typeof limit !== "number") continue;
            type.validators.push({
                type: kind,
                [kind]: limit,
                message: `${path} length`,
                validator: (value: unknown) => {
                    const clear = openSecret(path, value);
                    return typeof clear !== "string" || clear === "" || (kind === "maxlength" ? clear.length <= limit : clear.length >= limit);
                },
            });
        }
    }
    const previous = (schema.get("toJSON") ?? {}) as any;
    schema.set("toJSON", {
        ...previous,
        transform(doc: any, ret: any, options: any) {
            const result = previous.transform ? previous.transform(doc, ret, options) : ret;
            for (const path of paths) {
                if (result[path] !== undefined && result[path] !== null && result[path] !== "") result[path] = SECRET_MASK;
            }
            return result;
        },
    });
}

/**
 * At start: seals the secrets still in clear (saved before, or without
 * HELIX_SECRET), in the devices and in their saved configurations.
 */
export async function sealExistingSecrets(): Promise<void> {
    if (!hasSecret()) {
        const models = Object.values(mongoose.models).filter((m) => secretPathsOf(m.schema).length > 0);
        if (models.length) log.warn(SCOPE, "HELIX_SECRET is not set: the passwords and tokens of the devices are kept in clear in the database.");
        return;
    }
    const versions = mongoose.models.ConfigurationVersion;
    for (const model of Object.values(mongoose.models)) {
        const paths = secretPathsOf(model.schema);
        if (!paths.length) continue;
        let sealed = 0;
        const clear = { $or: paths.map((path) => ({ [path]: { $type: "string", $ne: "", $not: /^sealed:/ } })) };
        for (const raw of await model.collection.find(clear).toArray()) {
            const update: Record<string, unknown> = {};
            for (const path of paths) if (typeof raw[path] === "string" && raw[path] && !isSealed(raw[path])) update[path] = sealSecret(path, raw[path]);
            await model.collection.updateOne({ _id: raw._id }, { $set: update });
            sealed++;
        }
        if (versions) {
            const clearVersions = { resourceType: model.modelName, $or: paths.map((path) => ({ [`data.${path}`]: { $type: "string", $ne: "", $not: /^sealed:/ } })) };
            for (const raw of await versions.collection.find(clearVersions).toArray()) {
                const update: Record<string, unknown> = {};
                for (const path of paths) {
                    const value = raw.data?.[path];
                    if (typeof value === "string" && value && !isSealed(value)) update[`data.${path}`] = sealSecret(path, value);
                }
                await versions.collection.updateOne({ _id: raw._id }, { $set: update });
                sealed++;
            }
        }
        if (sealed) log.info(SCOPE, `${model.modelName}: ${sealed} secret value(s) encrypted with HELIX_SECRET`);
    }
}
