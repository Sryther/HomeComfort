import { Document, model, Schema } from 'mongoose';

import { videoProjectorFields, VideoProjectorFields } from "../VideoProjector";
import { softDelete } from "../../../../lib/api/softDelete";

/** A ViewSonic projector, driven through a serial port of the server (collection `viewsonics`). */
export interface ViewSonicDocument extends Document, VideoProjectorFields {
    serialPortPath: string
}

const ViewSonicModel = new Schema<ViewSonicDocument>({
    ...videoProjectorFields(["PX800HD"], "PX800HD"),
    serialPortPath: {
        title: "Port série",
        example: "/dev/ttyUSB0",
        description: "Chemin du port série sur l'hôte du serveur.",
        type: String,
        required: true
    }
});

ViewSonicModel.plugin(softDelete);

const ViewSonic = model<ViewSonicDocument>('ViewSonic', ViewSonicModel);

export default ViewSonic;
