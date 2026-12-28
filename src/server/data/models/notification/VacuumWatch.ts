import { Document, model, Schema } from "mongoose";

/**
 * What the server last saw of a robot vacuum, to notify the end of a cleaning
 * or an error once, even with several instances of the server (they share it).
 * `_id`: the robot.
 */
export interface VacuumWatchDocument extends Document<string> {
    /** A cleaning is going on (started, paused or recharging to resume). */
    cleaning: boolean;
    cleaningSince?: Date;
    /** The error reported (0: none). */
    errorCode: number;
    activity?: string;
    updatedAt: Date;
}

const VacuumWatchSchema = new Schema<VacuumWatchDocument>({
    _id: { type: String, required: true },
    cleaning: { type: Boolean, default: false },
    cleaningSince: { type: Date },
    errorCode: { type: Number, default: 0 },
    activity: { type: String },
    updatedAt: { type: Date, default: () => new Date() },
}, { collection: "vacuumwatch" });

export default model<VacuumWatchDocument>("VacuumWatch", VacuumWatchSchema);
