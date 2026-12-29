import {Document, model, Schema, Types} from 'mongoose';
import { roomField } from "../../room";
import { softDelete } from "../../../../lib/api/softDelete";

/**
 * Represents a light document that extends the base `Document` interface.
 * This interface contains properties related to a specific lighting device configuration.
 *
 * @interface LightDocument
 * @extends Document
 *
 * @property {string} idHue - The unique identifier for the light in the Hue system.
 * @property {string} name - The name of the light.
 * @property {any} [state] - An optional property representing the current state of the light.
 * @property {Types.ObjectId} bridge - The ObjectId reference to the associated bridge device.
 * @property {string} [productname] - An optional property denoting the product name of the light.
 */
export interface LightDocument extends Document {
    idHue: string,
    name: string,
    room?: string,
    state?: any,
    bridge: Types.ObjectId,
    productname?: string
}

/**
 * Schema definition for LightSchema.
 * Represents a structure for storing information about a light device.
 *
 * @typedef {Schema<LightDocument>} LightSchema
 * @property {String} idHue            - Unique identifier for the light, typically provided by the Hue system. Required.
 * @property {String} name             - User-defined name of the light. Required.
 * @property {Object} [state]          - Current state of the light, such as on/off or brightness. Optional.
 * @property {Schema.Types.ObjectId} bridge - Reference to the bridge associated with the light. Required.
 * @property {String} [productname]    - Name of the product model associated with the light. Optional.
 */
const LightSchema = new Schema<LightDocument>({
    idHue: {
        title: "Identifiant Hue",
        readOnly: true,
        type: String,
        required: true
    },
    name: {
        title: "Nom",
        type: String,
        required: true
    },
    room: roomField,
    state: {
        title: "État",
        readOnly: true,
        type: Object,
        required: false
    },
    bridge: {
        title: "Pont",
        readOnly: true,
        type: Schema.Types.ObjectId,
        required: true
    },
    productname: {
        title: "Produit",
        readOnly: true,
        type: String,
        required: false
    }
});

LightSchema.plugin(softDelete);

const Light = model<LightDocument>('Light', LightSchema);

export default Light;
