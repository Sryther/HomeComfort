import { Document, model, Schema } from "mongoose";

/** A notification sent to the screens and the phones (end of cleaning, robot error…). Kept 30 days. */
export interface NotificationDocument extends Document {
    kind: string;
    title: string;
    body: string;
    severity: "info" | "success" | "warning" | "error";
    deviceType?: string;
    deviceId?: string;
    at: Date;
}

const NotificationSchema = new Schema<NotificationDocument>({
    kind: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    severity: { type: String, enum: ["info", "success", "warning", "error"], default: "info" },
    deviceType: { type: String },
    deviceId: { type: String },
    at: { type: Date, required: true, default: () => new Date(), expires: 30 * 24 * 3600 },
}, { collection: "notifications" });

NotificationSchema.index({ at: -1 });

export default model<NotificationDocument>("Notification", NotificationSchema);
