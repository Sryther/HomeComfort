import { Document, model, Schema } from "mongoose";

/**
 * The order of the rooms and of the devices on the home page of the app (one
 * document, the same for every screen). What is not listed comes after, in the
 * default order.
 */
export interface HomeOrderDocument extends Document<string> {
    /** Room names, first shown first; "" for the devices without a room. */
    rooms: string[];
    /** Devices, as "kind:id" (e.g. "vacuum:6b2c…"), first shown first in their room. */
    devices: string[];
    updatedAt: Date;
}

const HomeOrderSchema = new Schema<HomeOrderDocument>({
    _id: { type: String, required: true },
    rooms: { type: [String], default: [] },
    devices: { type: [String], default: [] },
    updatedAt: { type: Date, required: true },
});

const HomeOrder = model<HomeOrderDocument>("HomeOrder", HomeOrderSchema);

export default HomeOrder;
