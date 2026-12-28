import { Document, model, Schema } from "mongoose";

/** Keys the server makes for itself (the Web Push keys), the private part encrypted with HELIX_SECRET. */
export interface ServerKeyDocument extends Document<string> {
    publicKey: string;
    /** Sealed (lib/secrets). */
    privateKey: string;
    createdAt: Date;
}

const ServerKeySchema = new Schema<ServerKeyDocument>({
    _id: { type: String, required: true },
    publicKey: { type: String, required: true },
    privateKey: { type: String, required: true },
    createdAt: { type: Date, default: () => new Date() },
}, { collection: "serverkeys" });

export default model<ServerKeyDocument>("ServerKey", ServerKeySchema);
