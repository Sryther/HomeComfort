import React, { useState } from "react";
import { Alert, Box, Button, Chip, LinearProgress, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { ArrowRightAlt, CleaningServices, Cyclone, EvStation, Key, NotificationsActive, Pause, PlayArrow, Stop, WaterDrop } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection } from "./DeviceCard";
import { vacuumApi, VacuumAction } from "./api";
import { useDeviceAction, usePolling } from "./hooks";
import { formatNumber } from "./format";
import VacuumMap from "./VacuumMap";
import XiaomiAccountDialog from "./XiaomiAccountDialog";
import XiaomiAccountStatus from "./XiaomiAccountStatus";
import { RADIUS } from "../../theme";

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
    /** Robots that also mop: mode of the next start, and the modes to choose from. */
    cleaningMode?: number;
    cleaningModes?: Array<{ value: number; label: string }>;
    errorCode?: number;
    errorLabel?: string;
    cleanedArea?: number;
    cleaningTime?: number;
}

/**
 * Icon of a cleaning mode, from its name: a cyclone to vacuum, a drop to mop,
 * both to do both, with an arrow when one comes after the other.
 */
function ModeIcon({ label }: { label: string }) {
    const text = label.toLowerCase();
    const vacuum = text.includes("aspir");
    const mop = text.includes("lav");
    const then = text.includes("puis");
    return (
        <>
            {vacuum && <Cyclone aria-hidden />}
            {then && <ArrowRightAlt aria-hidden sx={{ fontSize: "16px !important", opacity: 0.7 }} />}
            {mop && <WaterDrop aria-hidden />}
            {!vacuum && !mop && <Box component="span" sx={{ fontSize: 13 }}>{label}</Box>}
        </>
    );
}

/** Labels for a robot that only gives `cleaning`/`charging` (server older than the activities). */
const fallbackLabel = (state: VacuumState) => state.cleaning ? "En nettoyage" : state.charging ? "En charge" : "À l’arrêt";

const formatDuration = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes}\u00a0min` : `${Math.floor(minutes / 60)}\u00a0h\u00a0${String(minutes % 60).padStart(2, "0")}`;
};

export default function VacuumCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: state, setData, reach, refresh } = usePolling<VacuumState>(() => vacuumApi.state(id), 10000, { topic: `/cleaning/roborocks/devices/${id}/capabilities/state` });
    const { pending, run } = useDeviceAction(name, refresh);
    // Xiaomi account: to take the token, or to sign in before reading the map.
    const [account, setAccount] = useState<{ purpose: "token" | "login"; then?: () => void } | null>(null);

    const battery = typeof state?.batteryLevel === "number" ? state.batteryLevel : undefined;
    const activity: Activity = state?.activity ?? (state?.cleaning ? "cleaning" : state?.charging ? "charging" : "idle");
    const atBase = activity === "charging" || activity === "docked";
    const busy = pending !== null;
    // Out of its base for a cleaning: the map is shown on the card, live.
    const running = activity === "cleaning" || activity === "returning" || activity === "paused" || (!!state?.resumable && !atBase);

    const act = (action: VacuumAction, messages: { success: string; failure: string }, value?: number) =>
        run(action, async () => {
            const next = await vacuumApi.control(id, action, value);
            if (next && typeof next === "object") setData(next);
        }, messages);

    // Vacuum, mop or both: chosen before starting (the robot's own mode at first).
    const [chosenMode, setChosenMode] = useState<number | undefined>(undefined);
    const modes = state?.cleaningModes ?? [];
    const mode = modes.find((m) => m.value === (chosenMode ?? state?.cleaningMode)) ?? modes[0];
    const start = () => act("start", {
        success: mode ? `nettoyage lancé (${mode.label.toLowerCase()})` : "nettoyage lancé",
        failure: "lancer le nettoyage",
    }, mode?.value);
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

    // Icons only: the name is in the tooltip and read by screen readers.
    const button = (label: string, icon: React.ReactElement, onClick: () => void, primary = false) => (
        <Tooltip title={label}>
            <Box component="span" sx={{ flex: 1, display: "flex" }}>
                <Button
                    variant={primary ? "tonal" : "outlined"}
                    aria-label={label}
                    onClick={onClick}
                    disabled={busy}
                    fullWidth
                    sx={{ minHeight: 52, "& svg": { fontSize: 28 } }}
                >
                    {icon}
                </Button>
            </Box>
        </Tooltip>
    );

    // The modes in icons (vacuum: a cyclone, mop: a drop); the name in the tooltip.
    const modeChoice = modes.length > 1 && (
        <ToggleButtonGroup
            exclusive
            fullWidth
            value={mode?.value ?? null}
            onChange={(_e, value) => { if (value !== null) setChosenMode(value); }}
            aria-label="Mode de nettoyage"
            disabled={busy}
            color="primary"
            sx={{ mb: 1.5 }}
        >
            {modes.map((m) => (
                <Tooltip key={m.value} title={m.label}>
                    <ToggleButton value={m.value} aria-label={m.label} sx={{
                        minHeight: 44, px: 0.5, gap: 0.25, "& svg": { fontSize: 22 },
                        // The chosen mode, clearly (the start button stays the brightest).
                        "&.Mui-selected, &.Mui-selected:hover": { bgcolor: "accent.soft", color: "primary.main" },
                    }}>
                        <ModeIcon label={m.label} />
                    </ToggleButton>
                </Tooltip>
            ))}
        </ToggleButtonGroup>
    );

    let buttons: React.ReactNode;
    // The mode is chosen where "Nettoyer" is shown.
    const startShown = activity !== "cleaning" && !state?.resumable;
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
            busy={pending !== null}
            actions={state && (
                <>
                    {startShown && modeChoice}
                    <Stack direction="row" spacing={1}>{buttons}</Stack>
                </>
            )}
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
                        {state && !running && (
                            <SettingsSection title="Carte" description="Lue depuis le compte Xiaomi, où le robot l’envoie après chaque nettoyage. Pendant un nettoyage, elle s’affiche en direct sur la page des équipements.">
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
                            <LinearProgress variant="determinate" value={battery} color={battery < 20 ? "warning" : "primary"} sx={{ height: 8, borderRadius: RADIUS.sm }} aria-label="Niveau de batterie" />
                        </Box>
                    )}
                    {running && <VacuumMap id={id} name={name} live onSignIn={(then) => setAccount({ purpose: "login", then })} />}
                    {state.errorLabel && <Alert severity={activity === "error" ? "error" : "warning"} sx={{ py: 0 }}>{state.errorLabel}</Alert>}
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
