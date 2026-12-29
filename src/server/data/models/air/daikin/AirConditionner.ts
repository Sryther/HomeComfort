import { isIPv4, isIPv6 } from 'node:net';
import { Document, Schema, model } from 'mongoose';
import { roomField } from "../../room";
import { softDelete } from "../../../../lib/api/softDelete";

/**
 * Interface representing a Daikin Air Conditioner document.
 * Extends the base `Document` interface.
 *
 * Used to define the structure for storing information about a Daikin Air Conditioner.
 *
 * Properties:
 * - `name` (string): The name or identifier of the air conditioner.
 * - `ip4` (string | undefined): The IPv4 address of the air conditioner, if available.
 * - `ip6` (string | undefined): The IPv6 address of the air conditioner, if available.
 */
export interface DaikinAirConditionerDocument extends Document {
    name: string,
    room?: string,
    ip4?: string,
    ip6?: string
}

/**
 * Schema definition for the Daikin Air Conditioner entity.
 * Represents the structure of a Daikin Air Conditioner document in the database.
 *
 * @typedef {Schema} DaikinAirConditionerSchema
 *
 * @property {String} name - The name of the air conditioner. This field is required.
 * @property {String} ip4 - The IPv4 address of the air conditioner. This field is optional and validated as a valid IPv4 address.
 * @property {String} ip6 - The IPv6 address of the air conditioner. This field is optional and validated as a valid IPv6 address.
 */
const DaikinAirConditionerSchema = new Schema<DaikinAirConditionerDocument>({
    name: {
        title: "Nom",
        type: String,
        required: true
    },
    room: roomField,
    ip4: {
        title: "Adresse IPv4",
        format: "ipv4",
        type: String,
        validate: isIPv4,
        required: false
    },
    ip6: {
        title: "Adresse IPv6",
        format: "ipv6",
        type: String,
        validate: isIPv6,
        required: false
    }
});

DaikinAirConditionerSchema.plugin(softDelete);

const DaikinAirConditioner = model<DaikinAirConditionerDocument>('DaikinAirConditioner', DaikinAirConditionerSchema);

export default DaikinAirConditioner;
