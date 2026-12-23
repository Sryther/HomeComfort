import { Document, model, Schema } from "mongoose";

/**
 * The Xiaomi cloud session of Helix (one at most), encrypted with the server's
 * secret (HELIX_SECRET): never in clear in the database. The identifiers used
 * to sign in are not part of it.
 */
export interface XiaomiSessionDocument extends Document<string> {
    /** AES-256-GCM: base64 of IV (12 bytes) + tag (16 bytes) + ciphertext. */
    payload: string;
    /** When the user signed in. */
    since: Date;
    /** Last change (sign-in or renewal): lets the other instances of the server catch up. */
    updatedAt: Date;
}

const XiaomiSessionSchema = new Schema<XiaomiSessionDocument>({
    _id: { type: String, required: true },
    payload: { type: String, required: true },
    since: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
});

const XiaomiSession = model<XiaomiSessionDocument>("XiaomiSession", XiaomiSessionSchema);

export default XiaomiSession;
