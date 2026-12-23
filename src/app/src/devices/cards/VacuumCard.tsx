import React, { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Stack, Typography } from "@mui/material";
import { CleaningServices, EvStation, Key, NotificationsActive, Pause, PlayArrow, Stop } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection } from "./DeviceCard";
import { vacuumApi, VacuumAction } from "./api";
import { useDeviceAction, usePolling } from "./hooks";
import { formatNumber } from "./format";
import VacuumMap from "./VacuumMap";
import XiaomiAccountDialog from "./XiaomiAccountDialog";
import XiaomiAccountStatus from "./XiaomiAccountStatus";

type Activity = "cleaning" | "paused" | "returning" | "charging" | "docked" | "idle" | "error" | "other";

interface VacuumState {
    model?: string;
    modelName?: string;
    activity?: Activity;
    label?: string;
    batteryLevel?: number;
    cleaning?: boolean;
    charging?: boolean;
    resumable?: boolean;
    fanSpeed?: number;
    fanSpeeds?: Array<{ value: number; label: string }>;
    errorCode?: number;
    errorLabel?: string;
    cleanedArea?: number;
    cleaningTime?: number;
}

/** Labels for a robot that only gives `cleaning`/`charging` (server older than the activities). */
const fallbackLabel = (state: VacuumState) => state.cleaning ? "En nettoyage" : state.charging ? "En charge" : "À l’arrêt";

const formatDuration = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes}\u00a0min` : `${Math.floor(minutes / 60)}\u00a0h\u00a0${String(minutes % 60).padStart(2, "0")}`;
};

export default function VacuumCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: state, setData, reach, refresh } = usePolling<VacuumState>(() => vacuumApi.state(id), 10000);
    const { pending, run } = useDeviceAction(name, refresh);
    // Xiaomi account: to take the token, or to sign in before reading the map.
    const [account, setAccount] = useState<{ purpose: "token" | "login"; then?: () => void } | null>(null);

    const battery = typeof state?.batteryLevel === "number" ? state.batteryLevel : undefined;
    const activity: Activity = state?.activity ?? (state?.cleaning ? "cleaning" : state?.charging ? "charging" : "idle");
    const atBase = activity === "charging" || activity === "docked";
    const busy = pending !== null;

    const act = (action: VacuumAction, messages: { success: string; failure: string }, value?: number) =>
        run(action, async () => {
            const next = await vacuumApi.control(id, action, value);
            if (next && typeof next === "object") setData(next);
        }, messages);

    const start = () => act("start", { success: "nettoyage lancé", failure: "lancer le nettoyage" });
    const resume = () => act("resume", { success: "nettoyage repris", failure: "reprendre le nettoyage" });
    const pause = () => act("pause", { success: "en pause", failure: "mettre en pause" });
    const stop = () => act("stop", { success: "arrêté", failure: "arrêter le robot" });
    const dock = () => act("dock", { success: "retour à la base", failure: "renvoyer le robot à sa base" });

    const statusText = !state ? "Chargement…"
        : [state.label ?? fallbackLabel(state), battery !== undefined ? `${battery}\u00a0%` : null].filter(Boolean).join(" · ");

    const lastCleaning = [
        state?.cleanedArea ? `${formatNumber(state.cleanedArea)}\u00a0m²` : null,
        state?.cleaningTime ? formatDuration(state.cleaningTime) : null,
    ].filter(Boolean).join(" · ");

    const button = (label: string, icon: React.ReactElement, onClick: () => void, primary = false) => (
        <Button variant={primary ? "contained" : "outlined"} size={primary ? "large" : "medium"} startIcon={icon} onClick={onClick} disabled={busy} fullWidth sx={{ minHeight: primary ? 52 : 48 }}>
            {label}
        </Button>
    );

    let buttons: React.ReactNode;
    if (activity === "cleaning") {
        buttons = <>{button("Pause", <Pause />, pause)}{button("Arrêter", <Stop />, stop)}{button("Base", <EvStation />, dock)}</>;
    } else if (state?.resumable && !atBase) {
        buttons = <>{button("Reprendre", <PlayArrow />, resume, true)}{button("Arrêter", <Stop />, stop)}{button("Base", <EvStation />, dock)}</>;
    } else if (state?.resumable) {
        // Recharging in the middle of a cleaning: it goes on by itself.
        buttons = <>{button("Reprendre", <PlayArrow />, resume)}{button("Arrêter", <Stop />, stop)}</>;
    } else if (activity === "returning") {
        buttons = <>{button("Arrêter", <Stop />, stop)}{button("Nettoyer", <PlayArrow />, start)}</>;
    } else {
        buttons = <>{button("Nettoyer", <PlayArrow />, start, true)}{!atBase && button("Base", <EvStation />, dock)}</>;
    }

    const fanSpeeds = state?.fanSpeeds ?? [];

    return (
        <>
        <DeviceCard
            icon={<CleaningServices />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: !state ? "neutral" : activity === "cleaning" || activity === "returning" ? "on" : "off" }}
            details={{
                resource: { path: "cleaning/roborocks/devices", id, name },
                information: [
                    ["Adresse IP", data.ip],
                    ["Modèle", state?.modelName ? `${state.modelName} (${state.model})` : state?.model ?? (data.type !== "default" ? data.type : undefined)],
                    ["Dernier nettoyage", lastCleaning || undefined],
                ],
                settings: (
                    <>
                        {state && (
                            <SettingsSection title="Carte" description="Lue depuis le compte Xiaomi, où le robot l’envoie après chaque nettoyage.">
                                <VacuumMap id={id} name={name} onSignIn={(then) => setAccount({ purpose: "login", then })} />
                            </SettingsSection>
                        )}
                        {fanSpeeds.length > 0 && state && (
                            <SettingsSection title="Puissance d’aspiration" description="Pour les prochains nettoyages, et le nettoyage en cours.">
                                <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                                    {fanSpeeds.map((speed) => (
                                        <Chip
                                            key={speed.value}
                                            label={speed.label}
                                            color={state.fanSpeed === speed.value ? "primary" : "default"}
                                            variant={state.fanSpeed === speed.value ? "filled" : "outlined"}
                                            disabled={busy}
                                            onClick={() => act("fanSpeed", { success: `aspiration ${speed.label.toLowerCase()}`, failure: "changer la puissance d’aspiration" }, speed.value)}
                                            sx={{ height: 40, fontSize: 15 }}
                                        />
                                    ))}
                                </Stack>
                            </SettingsSection>
                        )}
                        {state && (
                            <SettingsSection title="Retrouver le robot" description="Le robot émet un son pour signaler où il se trouve.">
                                <Button variant="outlined" startIcon={<NotificationsActive />} disabled={busy} onClick={() => act("locate", { success: "le robot sonne", failure: "faire sonner le robot" })}>
                                    Faire sonner
                                </Button>
                            </SettingsSection>
                        )}
                    </>
                ),
                access: (
                    <>
                        <SettingsSection title="Compte Xiaomi" description="Sert à afficher la carte, à reprendre le jeton du robot quand il change, et à piloter le robot par Internet quand il ne répond pas sur le réseau local.">
                            <XiaomiAccountStatus onSignIn={() => setAccount({ purpose: "login" })} refreshKey={account} />
                        </SettingsSection>
                        <SettingsSection title="Jeton du robot" description="Nécessaire pour piloter le robot sur le réseau local. Une fois connecté au compte Xiaomi, il est repris tout seul si le robot le refuse (après une réinitialisation, par exemple).">
                            <Button variant="outlined" startIcon={<Key />} onClick={() => setAccount({ purpose: "token" })}>
                                Récupérer depuis le compte Xiaomi
                            </Button>
                        </SettingsSection>
                    </>
                ),
            }}
        >
            {state && (
                <Stack spacing={1.5}>
                    {battery !== undefined && (
                        <Box>
                            <Stack direction="row" sx={{ justifyContent: "space-between", mb: 0.5 }}>
                                <Typography variant="body2" sx={{ color: "text.secondary" }}>Batterie</Typography>
                                <Typography variant="body2">{battery}{"\u00a0"}%</Typography>
                            </Stack>
                            <LinearProgress variant="determinate" value={battery} color={battery < 20 ? "warning" : "primary"} sx={{ height: 8, borderRadius: 4 }} aria-label="Niveau de batterie" />
                        </Box>
                    )}
                    {state.errorLabel && <Alert severity={activity === "error" ? "error" : "warning"} sx={{ py: 0 }}>{state.errorLabel}</Alert>}
                    <Stack direction="row" spacing={1}>{buttons}</Stack>
                </Stack>
            )}
        </DeviceCard>
        {account && (
            <XiaomiAccountDialog
                open
                purpose={account.purpose}
                robot={{ id, name, ip: data.ip, model: state?.model }}
                onClose={() => setAccount(null)}
                onDone={() => {
                    const then = account.then;
                    setAccount(null);
                    refresh();
                    then?.();
                }}
            />
        )}
        </>
    );
}
