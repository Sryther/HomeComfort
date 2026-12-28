import { Document, model, Schema } from "mongoose";

/**
 * A browser (phone, tablet) that receives the notifications when the app is
 * closed (Web Push). `_id`: a hash of the endpoint.
 */
export interface PushSubscriptionDocument extends Document<string> {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    /** To recognise it in the list ("Chrome sur Android"). */
    label?: string;
    createdAt: Date;
    lastSuccessAt?: Date;
}

const PushSubscriptionSchema = new Schema<PushSubscriptionDocument>({
    _id: { type: String, required: true },
    endpoint: { type: String, required: true },
    keys: {
        p256dh: { type: String, required: true },
        auth: { type: String, required: true },
    },
    label: { type: String, maxlength: 200 },
    createdAt: { type: Date, required: true, default: () => new Date() },
    lastSuccessAt: { type: Date },
}, { collection: "pushsubscriptions" });

export default model<PushSubscriptionDocument>("PushSubscription", PushSubscriptionSchema);
