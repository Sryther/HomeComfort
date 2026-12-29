import { Document, model, Schema } from 'mongoose';

import { secretFields } from "../../../../lib/api/secretFields";
import { videoProjectorFields, VideoProjectorFields } from "../VideoProjector";
import { softDelete } from "../../../../lib/api/softDelete";

/** An Epson projector, driven over the network by ESC/VP21 commands (ESC/VP.net). */
export interface EpsonProjectorDocument extends Document, VideoProjectorFields {
    host: string;
    port: number;
    password?: string;
}

const EpsonProjectorModel = new Schema<EpsonProjectorDocument>({
    ...videoProjectorFields(["EH-QS100W", "EH-QS100B"], "EH-QS100W"),
    host: {
        title: "Adresse IP",
        example: "192.168.1.40",
        description: "Adresse du projecteur sur le réseau local (une adresse fixe, réservée dans la box, évite de la perdre).",
        type: String,
        required: true,
        trim: true,
    },
    port: {
        title: "Port",
        description: "Port ESC/VP.net du projecteur : 3629, sauf réglage particulier.",
        type: Number,
        min: 1,
        max: 65535,
        default: 3629,
    },
    password: {
        title: "Mot de passe de contrôle (Monitor Password)",
        description: "Le « Monitor Password » du projecteur (16 lettres ou chiffres au plus), défini dans Epson Web Control. Sur le projecteur, réglez aussi Réseau > Paramètres réseau > Contrôle projecteur > Communication par commandes sur « Compatible ».",
        type: String,
        maxLength: 16,
        format: "password",
        secret: true,
        required: false,
    },
});
EpsonProjectorModel.plugin(secretFields);

EpsonProjectorModel.plugin(softDelete);

const EpsonProjector = model<EpsonProjectorDocument>('EpsonProjector', EpsonProjectorModel);

export default EpsonProjector;
