import { Document, model, Schema } from 'mongoose';

import { secretFields } from "../../../../lib/api/secretFields";
import { videoProjectorFields, VideoProjectorFields } from "../VideoProjector";
import { softDelete } from "../../../../lib/api/softDelete";

/**
 * An Epson projector, driven by ESC/VP21 commands: over its RS-232 port
 * (`connection: "serial"`, `serialPortPath`) or over the network
 * (`connection: "network"`, `host`, `port`, `password`, ESC/VP.net).
 */
export interface EpsonProjectorDocument extends Document, VideoProjectorFields {
    connection: "network" | "serial";
    host?: string;
    port: number;
    password?: string;
    serialPortPath?: string;
}

const isSerial = function (this: { connection?: string }) { return this.connection === "serial"; };
const isNetwork = function (this: { connection?: string }) { return this.connection !== "serial"; };

const EpsonProjectorModel = new Schema<EpsonProjectorDocument>({
    ...videoProjectorFields(["EH-QS100W", "EH-QS100B"], "EH-QS100W"),
    connection: {
        title: "Connexion",
        description: "Par le port RS-232 du projecteur, relié au serveur Helix (adaptateur USB), ou par le réseau local.",
        type: String,
        enum: ["serial", "network"],
        "x-enumLabels": { serial: "Port série (RS-232)", network: "Réseau (ESC/VP.net)" },
        // The projectors saved before the choice existed are on the network.
        default: "network",
        required: true,
    },
    serialPortPath: {
        title: "Port série",
        example: "/dev/ttyUSB0",
        description: "Chemin du port série sur l’hôte du serveur (un lien de /dev/serial/by-id ne change pas d’un redémarrage à l’autre). 9600 bauds, câble croisé (null modem).",
        type: String,
        trim: true,
        required: isSerial,
        "x-visibleWhen": { connection: "serial" },
    },
    host: {
        title: "Adresse IP",
        example: "192.168.1.40",
        description: "Adresse du projecteur sur le réseau local (une adresse fixe, réservée dans la box, évite de la perdre).",
        type: String,
        required: isNetwork,
        trim: true,
        "x-visibleWhen": { connection: "network" },
    },
    port: {
        title: "Port",
        description: "Port ESC/VP.net du projecteur : 3629, sauf réglage particulier.",
        type: Number,
        min: 1,
        max: 65535,
        default: 3629,
        "x-visibleWhen": { connection: "network" },
    },
    password: {
        title: "Mot de passe de contrôle (Monitor Password)",
        description: "Le « Monitor Password » du projecteur (16 lettres ou chiffres au plus), défini dans Epson Web Control. Sur le projecteur, réglez aussi Réseau > Paramètres réseau > Contrôle projecteur > Communication par commandes sur « Compatible ».",
        type: String,
        maxLength: 16,
        format: "password",
        secret: true,
        required: false,
        "x-visibleWhen": { connection: "network" },
    },
});
EpsonProjectorModel.plugin(secretFields);

EpsonProjectorModel.plugin(softDelete);

const EpsonProjector = model<EpsonProjectorDocument>('EpsonProjector', EpsonProjectorModel);

export default EpsonProjector;
