import crypto from "crypto";

/**
 * Values kept encrypted in the database with the server's secret
 * (HELIX_SECRET, 16 characters at least), with a key per use.
 * AES-256-GCM: base64 of IV (12 bytes) + tag (16 bytes) + ciphertext.
 */

const keyFor = (purpose: string): Buffer | undefined => {
    const secret = process.env.HELIX_SECRET ?? "";
    if (secret.length < 16) return undefined;
    return crypto.createHash("sha256").update(`helix:${purpose}:${secret}`).digest();
};

export const hasSecret = () => (process.env.HELIX_SECRET ?? "").length >= 16;

export function seal(purpose: string, text: string): string {
    const key = keyFor(purpose);
    if (!key) throw new Error("HELIX_SECRET is not set");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function unseal(purpose: string, payload: string): string {
    const key = keyFor(purpose);
    if (!key) throw new Error("HELIX_SECRET is not set");
    const raw = Buffer.from(payload, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
