import { Document, model, Schema } from "mongoose";

/**
 * The last command sent to a projection screen, to estimate where it is: the
 * screen itself tells nothing. Kept apart from its configuration.
 */
export interface ScreenMotionDocument extends Document<string> {
    /** "down", "up" or "stop". */
    command: string;
    at: Date;
    /** Estimated position when the command was sent: 0 rolled up, 100 all the way down; null if unknown. */
    from: number | null;
}

const ScreenMotionSchema = new Schema<ScreenMotionDocument>({
    _id: { type: String, required: true },
    command: { type: String, required: true },
    at: { type: Date, required: true },
    from: { type: Number, default: null },
});

const ScreenMotion = model<ScreenMotionDocument>("ScreenMotion", ScreenMotionSchema);

export default ScreenMotion;
