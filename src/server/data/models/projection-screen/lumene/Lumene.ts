import { Document, model, Schema } from 'mongoose';
import { roomField } from "../../room";
import { softDelete } from "../../../../lib/api/softDelete";

/**
 * LumeneDocument is an interface that extends the base Document interface.
 * It represents a specific type of document with additional properties related
 * to identifying and connecting to a hardware serial port.
 *
 * Properties:
 *
 * - name: A string representing the name of the document or resource.
 * - serialPortPath: A string specifying the path to the serial port associated
 *   with this document.
 */
export interface LumeneDocument extends Document {
    name: string,
    room?: string,
    serialPortPath: string,
    /** Seconds the screen takes to go all the way down (or up). */
    travelTime?: number
}

/**
 * LumeneSchema defines the structure for the LumeneDocument model.
 * It specifies the required fields and their types.
 *
 * Fields:
 * - name: Represents the name associated with the Lumene document. It is a required string.
 * - serialPortPath: Represents the path to the serial port. It is a required string.
 */
const LumeneSchema = new Schema<LumeneDocument>({
    name: {
        title: "Nom",
        type: String,
        required: true
    },
    room: roomField,
    serialPortPath: {
        title: "Port série",
        example: "/dev/ttyUSB0",
        description: "Chemin du port série sur l'hôte du serveur.",
        type: String,
        required: true
    },
    travelTime: {
        title: "Durée de course (s)",
        description: "Temps, en secondes, que met la toile pour descendre complètement : sert à estimer sa position, que la toile n’indique pas.",
        example: 30,
        type: Number,
        required: false,
        min: 3,
        max: 300,
        default: 30
    }
});

LumeneSchema.plugin(softDelete);

const Lumene = model<LumeneDocument>('Lumene', LumeneSchema);

export default Lumene;
