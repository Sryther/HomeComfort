import {Document, model, Schema} from 'mongoose';

import Models from '../../../../lib/xiaomi/models';
import { MIOT_VACUUMS } from '../../../../lib/xiaomi/vacuum/MiotVacuum';
import IXiaomiDevice from '../../IXiaomiDevice';
import { roomField } from "../../room";
import { secretFields } from "../../../../lib/api/secretFields";
import { softDelete } from "../../../../lib/api/softDelete";

/**
 * Interface representing a Roborock document structure.
 * Combines properties of a Xiaomi device and a document.
 *
 * @interface RoborockDocument
 * @extends IXiaomiDevice
 * @extends Document
 *
 * @property {string} name - The name of the Roborock device.
 * @property {string} type - The type or model of the Roborock device.
 */
export interface RoborockDocument extends IXiaomiDevice, Document {
    name: string,
    room?: string,
    type: string
}

/**
 * Schema definition for a Roborock device, representing metadata and configuration
 * related to a specific Roborock unit.
 *
 * Fields:
 * - `name` (String, required): The name assigned to the Roborock device, used for identification.
 * - `token` (String, optional): The token associated with the Roborock device for authentication purposes.
 * - `ip` (String, optional): The IP address of the Roborock device, used for network communication.
 * - `type` (String, required): The model of the robot (a MIoT model such as `xiaomi.vacuum.d109gl`, or a
 *   Roborock model of the `Models` table), or "default" (the default) to ask the robot for it.
 */
const RoborockSchema = new Schema<RoborockDocument>({
    name: {
        title: "Nom",
        type: String,
        required: true
    },
    room: roomField,
    token: {
        title: "Jeton miIO",
        description: "Jeton de 32 caractères hexadécimaux du robot (chiffré dans la base). Les robots récents ne le donnent plus : il se récupère depuis le compte Xiaomi (par exemple avec Xiaomi Cloud Tokens Extractor).",
        format: "password",
        secret: true,
        type: String,
        required: false
    },
    ip: {
        title: "Adresse IP",
        format: "ipv4",
        type: String,
        required: false
    },
    type: {
        title: "Modèle",
        description: "Laissez « default » : le modèle est demandé au robot. À choisir seulement si la détection échoue.",
        type: String,
        enum: ["default", ...Object.keys(MIOT_VACUUMS), ...Object.keys(Models).filter((model) => model !== "default")],
        default: "default",
        required: true
    }
});

RoborockSchema.plugin(secretFields);

RoborockSchema.plugin(softDelete);

const Roborock = model<RoborockDocument>('Roborock', RoborockSchema);

export default Roborock;
