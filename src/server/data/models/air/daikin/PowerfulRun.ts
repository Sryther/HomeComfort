import { Document, Schema, model, Types } from "mongoose";

/**
 * A "Powerful" run in progress on a Daikin air conditioner: a fast heating or
 * cooling for a limited time. Kept in the database so that it still ends (and
 * the previous settings are put back) after a restart of the server.
 *
 * - `native`: the unit's own POWERFUL special mode, turned off at `until`
 *   (the unit usually ends it by itself after 20 minutes).
 * - `boost`: for units that refuse the special mode, the fan at its highest
 *   speed and the target temperature pushed up (heating) or down (cooling);
 *   `restore` holds the settings to put back at `until`, `applied` the ones
 *   that were set (they are only put back if the user did not change them).
 */
export interface PowerfulRunDocument extends Document {
    airConditioner: Types.ObjectId,
    method: "native" | "boost",
    startedAt: Date,
    until: Date,
    restore?: { targetTemperature?: number | string, fanRate?: number | string },
    applied?: { targetTemperature?: number | string, fanRate?: number | string },
}

const PowerfulRunSchema = new Schema<PowerfulRunDocument>({
    airConditioner: { type: Schema.Types.ObjectId, required: true, unique: true, ref: "DaikinAirConditioner" },
    method: { type: String, enum: ["native", "boost"], required: true },
    startedAt: { type: Date, required: true, default: () => new Date() },
    until: { type: Date, required: true },
    restore: { type: Schema.Types.Mixed, required: false },
    applied: { type: Schema.Types.Mixed, required: false },
}, { minimize: false });

const PowerfulRun = model<PowerfulRunDocument>("DaikinPowerfulRun", PowerfulRunSchema);

export default PowerfulRun;
