import { isIPv4, isIPv6 } from 'node:net';
import { isMACAddress } from 'is-mac-address';
import {Document, model, Schema} from 'mongoose';
import { roomField } from "../room";
import { softDelete } from "../../../lib/api/softDelete";
import { secretFields } from "../../../lib/api/secretFields";

/**
 * Represents a network endpoint document with IPv4, IPv6 addresses, gateways, and other related properties.
 * This interface extends the base Document type.
 *
 * Properties:
 * - `name`: The name of the endpoint.
 * - `ip4` (optional): The IPv4 address of the endpoint.
 * - `ip6` (optional): The IPv6 address of the endpoint.
 * - `gateway4` (optional): The IPv4 address of the gateway for this endpoint.
 * - `gateway6` (optional): The IPv6 address of the gateway for this endpoint.
 * - `port`: The port number associated with the endpoint.
 * - `mac`: The MAC address of the endpoint.
 * - `shutdownPort` (optional): The HTTP port of the shutdown service on the endpoint.
 * - `shutdownToken` (optional): The Bearer token of that service, encrypted with HELIX_SECRET.
 */
export interface EndpointDocument extends Document {
    name: string,
    room?: string,
    ip4?: string,
    ip6?: string,
    gateway4?: string,
    gateway6?: string,
    port: number,
    mac: string,
    shutdownPort?: number,
    shutdownToken?: string
}

/**
 * Defines the schema for an Endpoint document.
 *
 * This schema is used to represent endpoint configuration details in the database.
 * An endpoint typically includes identification information, IP addresses, network gateways,
 * port configuration, and a MAC address.
 *
 * Schema Fields:
 * - name: The name of the endpoint (required).
 * - ip4: The IPv4 address of the endpoint, validated as a proper IPv4 address (optional).
 * - ip6: The IPv6 address of the endpoint, validated as a proper IPv6 address (optional).
 * - gateway4: The IPv4 gateway address, validated as a proper IPv4 address (optional).
 * - gateway6: The IPv6 gateway address, validated as a proper IPv6 address (optional).
 * - port: The port number associated with the endpoint (optional).
 * - mac: The MAC address for the endpoint, validated as a proper MAC address (required).
 */
const EndpointSchema = new Schema<EndpointDocument>({
    name: {
        title: "Nom",
        type: String,
        required: true
    },
    room: roomField,
    ip4: {
        title: "Adresse IPv4",
        format: "ipv4",
        description: "Adresse utilisée pour vérifier que l’équipement répond (ping).",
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
    },
    gateway4: {
        title: "Passerelle / adresse de diffusion IPv4",
        format: "ipv4",
        description: "Destination du paquet Wake-on-LAN (par défaut : 255.255.255.255, diffusion sur le réseau local).",
        type: String,
        validate: isIPv4,
        required: false
    },
    gateway6: {
        title: "Passerelle / adresse de diffusion IPv6",
        description: "Destination du paquet Wake-on-LAN si aucune adresse IPv4 n’est renseignée.",
        format: "ipv6",
        type: String,
        validate: isIPv6,
        required: false
    },
    port: {
        title: "Port Wake-on-LAN",
        min: 0,
        max: 65535,
        description: "Port UDP du paquet magique (par défaut : 7).",
        type: Number,
        required: false
    },
    mac: {
        title: "Adresse MAC",
        format: "mac",
        example: "AA:BB:CC:DD:EE:FF",
        type: String,
        validate: isMACAddress,
        required: true
    },
    shutdownPort: {
        title: "Port du service d’arrêt",
        min: 1,
        max: 65535,
        description: "Port HTTP du service qui éteint l’ordinateur (GET /status, puis POST /shutdown), sur l’adresse IPv4, à défaut IPv6. Vide : pas d’arrêt depuis Helix.",
        type: Number,
        required: false
    },
    shutdownToken: {
        title: "Jeton du service d’arrêt",
        description: "Envoyé en « Authorization: Bearer » au service d’arrêt. Chiffré avec HELIX_SECRET, jamais réaffiché. Vide si le service n’en demande pas.",
        type: String,
        format: "password",
        secret: true,
        required: false
    }
});
EndpointSchema.plugin(secretFields);

EndpointSchema.plugin(softDelete);

const Endpoint = model<EndpointDocument>('Endpoint', EndpointSchema);

export default Endpoint;
