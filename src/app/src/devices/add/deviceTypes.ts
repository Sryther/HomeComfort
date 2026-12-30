import ApiClient from "../../api-client";
import { DeviceKind } from "../../home/homeDevices";

/**
 * What the "add a device" wizard knows of each type of device: where it is
 * created, how it can be found, and how to check that it answers.
 */

export type Discovery = "air" | "vacuum" | "serial" | "hue";

export interface DeviceModel {
    key: string;
    label: string;
    /** API address of the list (POST creates, `/schema` gives the form). */
    path: string;
    defaultName: string;
    /** Values set by the model (not shown in the form). */
    fixed?: Record<string, unknown>;
    discovery?: Discovery;
    /** Reads the device once it is created: a failure says why it does not answer. */
    test?: (id: string) => Promise<unknown>;
    /** Said before the form: what to do on the device. */
    hint?: string;
    /** Said when there is nothing to test. */
    untested?: string;
}

export interface DeviceType {
    kind: DeviceKind;
    label: string;
    description: string;
    models: DeviceModel[];
}

const get = (url: string) => ApiClient.getInstance().get(url);

export const DEVICE_TYPES: DeviceType[] = [
    {
        kind: "air",
        label: "Climatiseur",
        description: "Daikin avec module Wi-Fi",
        models: [{
            key: "daikin",
            label: "Daikin",
            path: "/air/daikin",
            defaultName: "Climatiseur",
            discovery: "air",
            test: (id) => get(`/air/daikin/${id}/information`),
            hint: "Le climatiseur doit être relié au même réseau que le serveur Helix (application Daikin Onecta ou Residential Controller).",
        }],
    },
    {
        kind: "light",
        label: "Lumières",
        description: "Pont Philips Hue et ses ampoules",
        models: [{ key: "hue", label: "Philips Hue", path: "/light/hue/bridge", defaultName: "Pont Hue", discovery: "hue" }],
    },
    {
        kind: "projector",
        label: "Vidéoprojecteur",
        description: "ViewSonic (port série) ou Epson (port série ou réseau)",
        models: [
            {
                key: "viewsonic-px800hd",
                label: "ViewSonic PX800HD",
                path: "/video-projector/viewsonic",
                defaultName: "Vidéoprojecteur",
                fixed: { projectorModel: "PX800HD" },
                discovery: "serial",
                test: (id) => get(`/video-projector/viewsonic/${id}/information`),
                hint: "Branchez le câble RS-232 du vidéoprojecteur sur le serveur Helix (adaptateur USB).",
            },
            ...["EH-QS100W", "EH-QS100B"].flatMap((model): DeviceModel[] => [
                {
                    key: `epson-${model.toLowerCase()}-serial`,
                    label: `Epson ${model} · port série`,
                    path: "/video-projector/epson",
                    defaultName: "Vidéoprojecteur",
                    fixed: { projectorModel: model, connection: "serial" },
                    discovery: "serial",
                    test: (id: string) => get(`/video-projector/epson/${id}/information`),
                    hint: "Branchez le port RS-232 du vidéoprojecteur sur le serveur Helix (adaptateur USB, câble croisé « null modem ») : 9600 bauds.",
                },
                {
                    key: `epson-${model.toLowerCase()}`,
                    label: `Epson ${model} · réseau`,
                    path: "/video-projector/epson",
                    defaultName: "Vidéoprojecteur",
                    fixed: { projectorModel: model, connection: "network" },
                    test: (id: string) => get(`/video-projector/epson/${id}/information`),
                    hint: "Sur le vidéoprojecteur : Réseau > Paramètres réseau > Contrôle projecteur > « Command Communication » sur Compatible, et un « Monitor Password » défini dans Epson Web Control. Dans Fonctionnement, « Standby Mode » sur Communication On pour pouvoir l’allumer depuis Helix.",
                },
            ]),
        ],
    },
    {
        kind: "screen",
        label: "Toile de projection",
        description: "Lumene motorisée (port série)",
        models: [{
            key: "lumene",
            label: "Lumene",
            path: "/projection-screen/lumene",
            defaultName: "Toile",
            discovery: "serial",
            hint: "Branchez le boîtier de commande de la toile sur le serveur Helix (adaptateur USB).",
            untested: "La toile ne répond pas aux commandes : essayez « Descendre » depuis sa carte pour vérifier le branchement.",
        }],
    },
    {
        kind: "vacuum",
        label: "Aspirateur robot",
        description: "Xiaomi ou Roborock",
        models: [{
            key: "xiaomi",
            label: "Xiaomi / Roborock",
            path: "/cleaning/roborocks/devices",
            defaultName: "Aspirateur",
            discovery: "vacuum",
            test: (id) => get(`/cleaning/roborocks/devices/${id}/capabilities/state`),
            hint: "Les robots récents ne donnent leur jeton qu’au compte Xiaomi : connectez-le pour qu’Helix le récupère.",
        }],
    },
    {
        kind: "computer",
        label: "Ordinateur",
        description: "Allumé à distance (Wake-on-LAN), éteint par son service d’arrêt",
        models: [{
            key: "wol",
            label: "Wake-on-LAN",
            path: "/network/endpoints",
            defaultName: "Ordinateur",
            hint: "Activez le Wake-on-LAN dans le BIOS et dans les réglages de la carte réseau. L’adresse MAC se lit dans les réglages réseau de l’ordinateur. Pour l’éteindre depuis Helix, renseignez le port de son service d’arrêt (GET /status, POST /shutdown) et, s’il en demande un, son jeton.",
            untested: "L’ordinateur sera réveillé à la première commande « Allumer ».",
        }],
    },
];

export interface Found {
    label: string;
    detail?: string;
    values: Record<string, unknown>;
    known: boolean;
    cloudDid?: string;
    /** Not in Helix, but in its trash: better restored than added again. */
    trashed?: { path: string; id: string; name: string };
}

export async function discover(kind: Exclude<Discovery, "hue">): Promise<{ found: Found[]; signedIn?: boolean }> {
    return (await get(`/discovery/${kind}`)).data;
}
