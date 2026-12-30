import React from "react";
import { Alert, Button, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { Theaters, Visibility, VisibilityOff } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection, Tone } from "./DeviceCard";
import { ProjectorInformation, ProjectorPower, projectorApi } from "./api";
import { useDeviceAction, usePolling } from "./hooks";
import { RADIUS } from "../../theme";

/** The projectors saved before there were several brands are ViewSonic ones. */
const DEFAULT_PATH = "/video-projector/viewsonic";

const STATUS: Record<ProjectorPower, { text: string; tone: Tone }> = {
    on: { text: "Allumé", tone: "on" },
    off: { text: "Éteint", tone: "off" },
    warming: { text: "Démarrage…", tone: "busy" },
    cooling: { text: "Extinction…", tone: "busy" },
    error: { text: "En défaut", tone: "neutral" },
    unknown: { text: "État inconnu", tone: "neutral" },
};

/**
 * A video projector, whatever its brand and model: on and off for all of
 * them; the input, the picture cut and the faults for the models that give
 * them (see `capabilities` in the state).
 */
export default function VideoProjectorCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const path = device.path ?? DEFAULT_PATH;
    const { data: info, setData, reach, refresh } = usePolling<ProjectorInformation>(() => projectorApi.information(path, id), 10000, { topic: `${path}/${id}/information` });
    const { pending, run } = useDeviceAction(name, refresh);

    const power = info?.power;
    const on = power === "on" || power === "warming";
    const transitioning = power === "warming" || power === "cooling";
    const capabilities = info?.capabilities;
    const seconds = info?.transitionSeconds ?? 30;

    const setPower = (next: boolean) => {
        if (info) setData({ ...info, power: info.capabilities.detailedPower ? (next ? "warming" : "cooling") : next ? "on" : "off" });
        run("power", () => (next ? projectorApi.powerOn(path, id) : projectorApi.powerOff(path, id)), {
            success: next ? "allumage en cours" : "extinction en cours",
            failure: next ? "allumer le vidéoprojecteur" : "éteindre le vidéoprojecteur",
        });
    };

    const setSource = (source: string) => {
        if (info) setData({ ...info, source });
        run("source", () => projectorApi.setSource(path, id, source), { failure: "changer d’entrée" });
    };

    const setMute = (muted: boolean) => {
        if (info) setData({ ...info, muted });
        run("mute", () => projectorApi.setMute(path, id, muted), { failure: muted ? "couper l’image" : "rétablir l’image" });
    };

    const status = power ? STATUS[power] : { text: "Chargement…", tone: "neutral" as Tone };
    const sources = info?.sources ?? [];
    const sourceLabel = sources.find((s) => s.code === info?.source)?.label ?? info?.source;
    // An Epson is on its serial port or on the network: only what it uses.
    const serial = data.connection === "serial" || (data.connection === undefined && Boolean(data.serialPortPath));
    const address = !serial && data.host ? (data.port && data.port !== 3629 ? `${data.host}:${data.port}` : data.host) : undefined;

    return (
        <DeviceCard
            busy={pending !== null}
            icon={<Theaters />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: status.text, tone: status.tone }}
            headerAction={info && (
                <Switch
                    checked={on}
                    onChange={(_, next) => setPower(next)}
                    disabled={pending === "power" || transitioning}
                    slotProps={{ input: { "aria-label": on ? `Éteindre ${name}` : `Allumer ${name}` } }}
                />
            )}
            actions={capabilities?.mute && power === "on" && (
                <Button
                    variant={info?.muted ? "tonal" : "outlined"}
                    size="large"
                    startIcon={info?.muted ? <Visibility /> : <VisibilityOff />}
                    onClick={() => setMute(!info?.muted)}
                    disabled={pending === "mute"}
                    fullWidth
                    sx={{ minHeight: 52 }}
                >
                    {info?.muted ? "Rétablir l’image" : "Couper l’image"}
                </Button>
            )}
            details={{
                resource: { path: path.replace(/^\//, ""), id, name },
                information: [
                    ["Modèle", info?.label],
                    ["Port série", serial ? data.serialPortPath : undefined],
                    ["Adresse IP", address],
                    ["Heures de la source lumineuse", info?.lightSourceHours != null ? `${info.lightSourceHours.toLocaleString("fr-FR")} h` : undefined],
                    ["Numéro de série", info?.serialNumber ?? undefined],
                ],
                settings: capabilities?.sources && sources.length > 0 && (
                    <SettingsSection
                        title="Entrée"
                        description={power === "on" ? undefined : "L’entrée se choisit quand le vidéoprojecteur est allumé."}
                    >
                        <ToggleButtonGroup
                            color="primary"
                            exclusive
                            value={info?.source ?? null}
                            onChange={(_, source) => source && setSource(source)}
                            disabled={power !== "on" || pending === "source"}
                            sx={{ flexWrap: "wrap", gap: 1, "& .MuiToggleButton-root": { border: 1, borderColor: "divider", borderRadius: `${RADIUS.md} !important`, px: 2, minHeight: 48 } }}
                        >
                            {sources.map((source) => <ToggleButton key={source.code} value={source.code}>{source.label}</ToggleButton>)}
                        </ToggleButtonGroup>
                    </SettingsSection>
                ),
            }}
        >
            <Stack spacing={1}>
                {info?.fault && <Alert severity="warning">{info.fault.label}</Alert>}
                {power === "on" && sourceLabel && capabilities?.sources && (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        Entrée : {sourceLabel}{info?.muted ? " · image coupée" : ""}
                    </Typography>
                )}
                {(pending === "power" || transitioning) && (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        Le vidéoprojecteur met environ {seconds} secondes à s’allumer ou à s’éteindre.
                    </Typography>
                )}
            </Stack>
        </DeviceCard>
    );
}
