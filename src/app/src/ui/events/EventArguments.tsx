import React, { useState } from "react";
import { Box, Button, Typography } from "@mui/material";

/** Readable names of the arguments sent to the API. */
const LABELS: Record<string, string> = {
    action: "Action",
    actions: "Actions",
    advancedCommand: "Commande avancée",
    args: "Arguments",
    bri: "Luminosité",
    brightness: "Luminosité",
    bridge: "Pont",
    clientKey: "Clé client",
    color: "Couleur",
    cronExpression: "Planification (cron)",
    ct: "Température de couleur",
    data: "Données",
    description: "Description",
    deviceId: "Équipement",
    deviceType: "Type d’équipement",
    enabled: "Activé",
    fanDirection: "Direction de la ventilation",
    fanRate: "Vitesse de ventilation",
    floor: "Étage",
    gateway4: "Passerelle IPv4",
    gateway6: "Passerelle IPv6",
    httpVerb: "Méthode",
    hue: "Teinte",
    ip: "Adresse IP",
    ip4: "Adresse IPv4",
    ip6: "Adresse IPv6",
    mac: "Adresse MAC",
    maps: "Cartes",
    mode: "Mode",
    name: "Nom",
    numberOfDevices: "Nombre d’équipements",
    on: "État",
    order: "Ordre",
    password: "Mot de passe",
    port: "Port",
    power: "État",
    route: "Route",
    sat: "Saturation",
    sceneId: "Scène",
    serialPortPath: "Port série",
    specialMode: "Mode spécial",
    svg: "Plan (SVG)",
    targetHumidity: "Humidité cible",
    targetTemperature: "Température cible",
    token: "Jeton",
    type: "Modèle",
    user: "Utilisateur",
    username: "Utilisateur",
};

/** Arguments whose value is never shown. */
const SECRET = /pass(word)?|secret|token|clientkey|apikey/i;

/** Technical fields, not shown. */
const HIDDEN = ["_id", "__v"];

/** Beyond this number of arguments, only the first ones are shown until expanded. */
const COLLAPSED_COUNT = 5;

/** Long texts (e.g. an SVG plan) are cut. */
const MAX_TEXT_LENGTH = 160;

const numberFormat = new Intl.NumberFormat("fr-FR");

const MODES: Record<string, string> = { HOT: "Chauffage", COLD: "Froid", AUTO: "Auto", AUTO1: "Auto", AUTO2: "Auto", FAN: "Ventilation", DEHUMDID: "Déshumidification", DEHUMIDIFICATOR: "Déshumidification" };
const SPECIAL_MODES: Record<string, string> = { "": "Aucun", ECONO: "Éco", STREAMER: "Purification", POWERFUL: "Puissant", "ECONO/STREAMER": "Éco + purification" };
const FAN_RATES: Record<string, string> = { AUTO: "Auto", SILENCE: "Silencieux", A: "Auto", B: "Silencieux" };

/** Some values, in words: modes, brightness in %, temperatures. */
function readable(name: string, value: any): string | undefined {
    if (name === "mode" && typeof value === "string") return MODES[value];
    if (name === "specialMode" && typeof value === "string") return SPECIAL_MODES[value];
    if (name === "fanRate") return FAN_RATES[String(value)] ?? (/^\d$/.test(String(value)) ? `Niveau ${value}` : undefined);
    if ((name === "bri" || name === "brightness") && typeof value === "number") return `${Math.round(value / 254 * 100)} %`;
    if (name === "targetTemperature" && typeof value === "number") return `${numberFormat.format(value)} °C`;
    if (name === "targetHumidity" && typeof value === "number") return `${numberFormat.format(value)} %`;
    if ((name === "on" || name === "power") && typeof value === "boolean") return value ? "Allumé" : "Éteint";
    return undefined;
}

export function labelOf(key: string): string {
    if (LABELS[key]) return LABELS[key];
    if (/^\d+$/.test(key)) return `Élément ${Number(key) + 1}`;
    const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const isPlainObject = (value: any): value is Record<string, any> =>
    value !== null && typeof value === "object" && !Array.isArray(value);

const isEmptyValue = (value: any): boolean =>
    value === undefined || value === null || value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (isPlainObject(value) && Object.keys(value).filter((k) => !HIDDEN.includes(k)).length === 0);

const entriesOf = (value: Record<string, any>): Array<[string, any]> =>
    Object.entries(value).filter(([key]) => !HIDDEN.includes(key));

/** A simple value, as text. */
function formatScalar(value: any): string {
    if (value === undefined || value === null || value === "") return "—";
    if (typeof value === "boolean") return value ? "Oui" : "Non";
    if (typeof value === "number") return numberFormat.format(value);
    const text = String(value);
    return text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}…` : text;
}

const isScalar = (value: any): boolean => value === null || typeof value !== "object";

function Value({ name, value }: { name: string; value: any }) {
    if (SECRET.test(name) && !isEmptyValue(value)) {
        return <Typography variant="body2" component="span" sx={{ color: "text.secondary" }}>•••••• (masqué)</Typography>;
    }
    if (isEmptyValue(value)) {
        return <Typography variant="body2" component="span" sx={{ color: "text.secondary" }}>{Array.isArray(value) ? "aucun" : "—"}</Typography>;
    }
    const words = readable(name, value);
    if (words) return <Typography variant="body2" component="span">{words}</Typography>;
    if (isScalar(value)) {
        return <Typography variant="body2" component="span" sx={{ wordBreak: "break-word" }}>{formatScalar(value)}</Typography>;
    }
    if (Array.isArray(value) && value.every(isScalar)) {
        return <Typography variant="body2" component="span" sx={{ wordBreak: "break-word" }}>{value.map(formatScalar).join(", ")}</Typography>;
    }
    // Objects, and lists of objects: one nested list per item.
    const entries: Array<[string, any]> = Array.isArray(value) ? value.map((item, index) => [String(index), item]) : entriesOf(value);
    return (
        <Box sx={{ borderLeft: 2, borderColor: "divider", pl: 1.5, mt: 0.5 }}>
            <Entries entries={entries} />
        </Box>
    );
}

function Entries({ entries }: { entries: Array<[string, any]> }) {
    return (
        <Box
            component="dl"
            sx={{
                m: 0,
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "minmax(120px, max-content) 1fr" },
                columnGap: 2,
                rowGap: { xs: 0, sm: 0.5 },
                "& dd": { m: 0, mb: { xs: 0.75, sm: 0 } },
            }}
        >
            {entries.map(([key, value]) => (
                <React.Fragment key={key}>
                    <Typography component="dt" variant="body2" sx={{ color: "text.secondary" }}>{labelOf(key)}</Typography>
                    <Box component="dd"><Value name={key} value={value} /></Box>
                </React.Fragment>
            ))}
        </Box>
    );
}

/**
 * The arguments of an event (the body of the request), as a list of readable
 * names and values rather than JSON. Secrets (passwords, tokens…) are masked.
 */
export default function EventArguments({ args }: { args: any }) {
    const [expanded, setExpanded] = useState(false);

    if (isEmptyValue(args)) {
        return <Typography variant="caption" sx={{ color: "text.secondary" }}>Sans argument</Typography>;
    }
    if (!isPlainObject(args)) {
        return <Entries entries={[["value", args]]} />;
    }

    const entries = entriesOf(args);
    const collapsible = entries.length > COLLAPSED_COUNT + 1;
    const shown = collapsible && !expanded ? entries.slice(0, COLLAPSED_COUNT) : entries;

    return (
        <Box>
            <Entries entries={shown} />
            {collapsible && (
                <Button size="small" sx={{ mt: 0.5, px: 0 }} onClick={() => setExpanded(!expanded)}>
                    {expanded ? "Afficher moins" : `Afficher les ${entries.length} arguments`}
                </Button>
            )}
        </Box>
    );
}
