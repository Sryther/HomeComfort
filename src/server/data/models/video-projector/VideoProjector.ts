import { roomField } from "../room";

/** The fields every video projector has, whatever its brand: the brand's schema adds how to reach it. */
export interface VideoProjectorFields {
    name: string;
    room?: string;
    /** Model in the brand (see lib/video-projector/models.ts). */
    projectorModel: string;
}

export function videoProjectorFields(models: string[], defaultModel: string) {
    return {
        name: {
            title: "Nom",
            type: String,
            required: true,
        },
        room: roomField,
        projectorModel: {
            title: "Modèle",
            description: "Modèle du vidéoprojecteur : il donne les commandes à utiliser.",
            type: String,
            enum: models,
            // The projectors saved before the models existed are of the first one.
            default: defaultModel,
            required: true,
        },
    };
}
