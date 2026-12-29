import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Box, Button, Chip, IconButton, Stack, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { AcUnit, Add, Air, Autorenew, Bolt, Home, LocalFireDepartment, Opacity, Park, Remove, Stop, WaterDrop } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection } from "./DeviceCard";
import { airApi } from "./api";
import { useDebouncedSender, useDeviceAction, usePolling } from "./hooks";
import { formatNumber } from "./format";
import AirConsumption from "./AirConsumption";
import { RADIUS } from "../../theme";

const MODES: Array<{ value: string; label: string; icon: React.ReactElement }> = [
    { value: "HOT", label: "Chauffage", icon: <LocalFireDepartment /> },
    { value: "COLD", label: "Froid", icon: <AcUnit /> },
    { value: "AUTO", label: "Auto", icon: <Autorenew /> },
    { value: "FAN", label: "Ventilation", icon: <Air /> },
    { value: "DEHUMDID", label: "Déshumidification", icon: <Opacity /> },
];

/**
 * Lasting special modes; a combination is written "A/B" by the air
 * conditioner. "Puissant" is apart: it runs for a limited time (see below).
 */
const SPECIAL_MODES: Array<{ value: string; label: string; description: string }> = [
    { value: "", label: "Aucun", description: "Fonctionnement normal." },
    { value: "ECONO", label: "Éco", description: "Consomme moins, chauffe ou refroidit plus doucement." },
    { value: "STREAMER", label: "Purification", description: "Purifie l’air." },
    { value: "ECONO/STREAMER", label: "Éco + purification", description: "Consomme moins et purifie l’air." },
];

/** Durations offered for "Puissant", in minutes. */
const POWERFUL_DURATIONS = [10, 20, 30, 60];
const POWERFUL_DEFAULT = 20;

/** The special modes, without "Puissant" ("POWERFUL/STREAMER" → "STREAMER"). */
const lastingSpecialModes = (specialMode?: string): string =>
    String(specialMode ?? "").split("/").filter((mode) => mode && mode !== "POWERFUL").join("/");

/** Minutes left until an ISO date, rounded up. */
const minutesLeft = (until: string | undefined, now: number): number =>
    until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 60000)) : 0;

/** Range accepted by the air conditioner. */
const MIN_TEMPERATURE = 10;
const MAX_TEMPERATURE = 32;

export const modeLabel = (mode?: string): string =>
    MODES.find((m) => m.value === mode || (m.value === "AUTO" && /^AUTO\d?$/.test(mode ?? "")))?.label ?? "";

const specialModeLabel = (specialMode?: string): string =>
    SPECIAL_MODES.find((m) => m.value === (specialMode ?? ""))?.label ?? specialMode ?? "";

const isReading = (value: unknown): boolean => value !== null && value !== undefined && value !== "" && value !== "-" && !Number.isNaN(Number(value));

/** Clock for the countdown, ticking every 15 seconds. */
function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 15000);
        return () => clearInterval(timer);
    }, [active]);
    return now;
}

export default function AirConditionerCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: info, setData, reach, refresh } = usePolling(() => airApi.information(id), 5000, { topic: `/air/daikin/${id}/information` });
    const { pending, run } = useDeviceAction(name, refresh);
    const control = info?.acControl ?? {};
    const sensor = info?.acSensor ?? {};
    const power: boolean = control.power === true;
    const powerful: { active?: boolean; until?: string; method?: string } = info?.powerful ?? {};
    const now = useNow(!!powerful.active);
    const powerfulMinutes = minutesLeft(powerful.until, now);
    const [powerfulDuration, setPowerfulDuration] = useState(POWERFUL_DEFAULT);
    const lasting = lastingSpecialModes(control.specialMode);
    const ledOn: boolean | undefined = typeof info?.commonBasic?.led === "boolean" ? info.commonBasic.led : undefined;

    // Target temperature shown at once on +/-, sent once the user stops pressing.
    const [target, setTarget] = useState<number | null>(null);
    useEffect(() => {
        if (target !== null && Number(control.targetTemperature) === target) setTarget(null);
    }, [control.targetTemperature, target]);
    const sendTarget = useDebouncedSender<number>((value) => {
        run("temperature", () => airApi.setValues(id, { targetTemperature: value }), { failure: `régler la température à ${formatNumber(value)} °C` })
            .then((ok) => { if (!ok) setTarget(null); });
    }, 700);
    const shownTarget: number | undefined = target ?? (control.targetTemperature !== undefined ? Number(control.targetTemperature) : undefined);
    const changeTarget = (delta: number) => {
        if (shownTarget === undefined || Number.isNaN(shownTarget)) return;
        const next = Math.min(MAX_TEMPERATURE, Math.max(MIN_TEMPERATURE, shownTarget + delta));
        setTarget(next);
        sendTarget(next);
    };

    const setPower = (on: boolean) => {
        setData((current: any) => current && { ...current, acControl: { ...current.acControl, power: on } });
        run("power", () => airApi.setValues(id, { power: on }), {
            success: on ? "allumée" : "éteinte",
            failure: on ? "allumer la climatisation" : "éteindre la climatisation",
        });
    };

    const setMode = (mode: string) => run("mode", () => airApi.setValues(id, { mode }), {
        success: `mode ${modeLabel(mode).toLowerCase()}`,
        failure: `passer en mode ${modeLabel(mode).toLowerCase()}`,
    });

    const setSpecialMode = (specialMode: string) => run("special", async () => {
        // Turn off the current special modes ("Puissant" apart), then turn on the chosen ones.
        for (const current of lasting.split("/").filter(Boolean)) {
            if (specialMode.split("/").includes(current)) continue;
            await airApi.setValues(id, { specialMode: current, specialModeActive: false });
        }
        for (const next of specialMode.split("/").filter(Boolean)) {
            if (lasting.split("/").includes(next)) continue;
            await airApi.setValues(id, { specialMode: next, specialModeActive: true });
        }
    }, { success: `mode spécial : ${specialModeLabel(specialMode).toLowerCase()}`, failure: "changer le mode spécial" });

    const startPowerful = (minutes: number) => run("powerful", async () => {
        const status = await airApi.powerful(id, true, minutes);
        setData((current: any) => current && { ...current, powerful: status, acControl: { ...current.acControl, power: true } });
        if (status?.method === "boost") {
            toast.info(`${name} : ce climatiseur ne propose pas le mode Puissant, Helix met la ventilation au maximum et pousse la consigne de 3 °C pendant ${minutes} min.`);
        } else {
            toast.success(`${name} : mode Puissant pendant ${minutes} min.`);
        }
    }, { failure: "lancer le mode Puissant" });

    const stopPowerful = () => run("powerful", async () => {
        await airApi.powerful(id, false);
        setData((current: any) => current && { ...current, powerful: { active: false } });
    }, { success: "mode Puissant arrêté", failure: "arrêter le mode Puissant" });

    const setLed = (on: boolean) => run("leds", async () => {
        await airApi.setLeds(id, on);
        setData((current: any) => current && { ...current, commonBasic: { ...current.commonBasic, led: on } });
    }, { success: on ? "voyant du module Wi-Fi allumé" : "voyant du module Wi-Fi éteint", failure: on ? "allumer le voyant du module Wi-Fi" : "éteindre le voyant du module Wi-Fi" });

    const statusText = !info ? "Chargement…" : power
        ? [`Allumée`, modeLabel(control.mode), powerful.active ? "Puissant" : "", lasting ? specialModeLabel(lasting) : ""].filter(Boolean).join(" · ")
        : "Éteinte";

    // Short readings, the icon says what they are (and the tooltip, in words).
    const sensors = [
        // The unit gives "-" (or nothing) for a sensor it does not have.
        isReading(sensor.indoorTemperature) ? { label: "Intérieur", icon: <Home />, value: `${formatNumber(Number(sensor.indoorTemperature))}\u00a0°C` } : null,
        isReading(sensor.outdoorTemperature) ? { label: "Extérieur", icon: <Park />, value: `${formatNumber(Number(sensor.outdoorTemperature))}\u00a0°C` } : null,
        isReading(sensor.indoorHumidity) ? { label: "Humidité", icon: <WaterDrop />, value: `${formatNumber(Number(sensor.indoorHumidity))}\u00a0%` } : null,
    ].filter((reading): reading is { label: string; icon: React.ReactElement; value: string } => !!reading);

    return (
        <DeviceCard
            busy={pending !== null}
            actions={info && (
                powerful.active ? (
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                        <Box
                            aria-live="polite"
                            aria-label={`Mode Puissant, encore ${powerfulMinutes} minutes`}
                            sx={{ flex: 1, minHeight: 48, whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 1, px: 1.5, borderRadius: RADIUS.md, bgcolor: "warningSoft", color: "warning.main", fontWeight: 600 }}
                        >
                            <Bolt aria-hidden />
                            {`${powerfulMinutes}\u00a0min`}
                        </Box>
                        <Tooltip title="Arrêter le mode Puissant">
                            <span>
                                <Button variant="outlined" color="warning" aria-label="Arrêter le mode Puissant" disabled={pending === "powerful"} onClick={stopPowerful} sx={{ minHeight: 48, minWidth: 52, px: 0 }}>
                                    <Stop />
                                </Button>
                            </span>
                        </Tooltip>
                    </Stack>
                ) : (
                    <Button variant="outlined" startIcon={<Bolt />} disabled={pending === "powerful"} onClick={() => startPowerful(POWERFUL_DEFAULT)} aria-label={`Mode Puissant pendant ${POWERFUL_DEFAULT} minutes`} sx={{ minHeight: 48 }}>
                        Puissant
                    </Button>
                )
            )}
            icon={<AcUnit />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: !info ? "neutral" : power ? "on" : "off" }}
            headerAction={info && (
                <Switch
                    checked={power}
                    onChange={(_, on) => setPower(on)}
                    disabled={pending === "power"}
                    slotProps={{ input: { "aria-label": power ? `Éteindre ${name}` : `Allumer ${name}` } }}
                />
            )}
            details={{
                resource: { path: "air/daikin", id, name },
                information: [["Adresse IPv4", data.ip4], ["Adresse IPv6", data.ip6]],
                settings: info && (
                    <>
                        <SettingsSection title="Consommation">
                            <AirConsumption id={id} />
                        </SettingsSection>
                        <SettingsSection title="Mode">
                            <ToggleButtonGroup
                                color="primary"
                                exclusive
                                value={MODES.some((m) => m.value === control.mode) ? control.mode : /^AUTO/.test(control.mode ?? "") ? "AUTO" : null}
                                onChange={(_, mode) => mode && setMode(mode)}
                                disabled={pending === "mode"}
                                sx={{ flexWrap: "wrap", gap: 1, "& .MuiToggleButton-root": { border: 1, borderColor: "divider", borderRadius: `${RADIUS.md} !important`, px: 1.5, minHeight: 48, gap: 1 } }}
                            >
                                {MODES.map((mode) => <ToggleButton key={mode.value} value={mode.value}>{mode.icon}{mode.label}</ToggleButton>)}
                            </ToggleButtonGroup>
                        </SettingsSection>
                        <SettingsSection
                            title="Puissant"
                            description="Chauffe ou refroidit au maximum pendant la durée choisie, puis le climatiseur reprend son réglage habituel. Le climatiseur est allumé s’il était éteint."
                        >
                            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
                                {POWERFUL_DURATIONS.map((minutes) => (
                                    <Chip
                                        key={minutes}
                                        label={`${minutes} min`}
                                        color={powerfulDuration === minutes ? "primary" : "default"}
                                        variant={powerfulDuration === minutes ? "filled" : "outlined"}
                                        onClick={() => setPowerfulDuration(minutes)}
                                        sx={{ height: 40, fontSize: 15 }}
                                    />
                                ))}
                            </Stack>
                            <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                                <Button variant="contained" startIcon={<Bolt />} disabled={pending === "powerful"} onClick={() => startPowerful(powerfulDuration)} sx={{ minHeight: 44 }}>
                                    {powerful.active ? `Relancer pour ${powerfulDuration} min` : `Lancer pour ${powerfulDuration} min`}
                                </Button>
                                {powerful.active && <Button variant="outlined" disabled={pending === "powerful"} onClick={stopPowerful} sx={{ minHeight: 44 }}>Arrêter</Button>}
                            </Stack>
                            {powerful.active && powerful.method === "boost" && (
                                <Typography variant="body2" sx={{ color: "text.secondary", mt: 1 }}>
                                    Ce climatiseur ne propose pas le mode Puissant : Helix a mis la ventilation au maximum et poussé la consigne de 3 °C, et remettra les réglages précédents à la fin.
                                </Typography>
                            )}
                        </SettingsSection>
                        <SettingsSection title="Mode spécial" description={SPECIAL_MODES.find((m) => m.value === lasting)?.description}>
                            <ToggleButtonGroup
                                color="primary"
                                exclusive
                                value={lasting}
                                onChange={(_, mode) => mode !== null && setSpecialMode(mode)}
                                disabled={pending === "special"}
                                sx={{ flexWrap: "wrap", gap: 1, "& .MuiToggleButton-root": { border: 1, borderColor: "divider", borderRadius: `${RADIUS.md} !important`, px: 1.5, minHeight: 48 } }}
                            >
                                {SPECIAL_MODES.map((mode) => <ToggleButton key={mode.value} value={mode.value}>{mode.label}</ToggleButton>)}
                            </ToggleButtonGroup>
                        </SettingsSection>
                        <SettingsSection
                            title="Voyant du module Wi-Fi"
                            description="Le voyant du module Wi-Fi qui relie le climatiseur au réseau. Le voyant de fonctionnement du climatiseur lui-même ne peut pas être piloté par le réseau : il se règle avec la télécommande."
                        >
                            {ledOn === undefined ? (
                                <Stack direction="row" spacing={1}>
                                    <Button variant="outlined" disabled={pending === "leds"} onClick={() => setLed(true)}>Allumer</Button>
                                    <Button variant="outlined" disabled={pending === "leds"} onClick={() => setLed(false)}>Éteindre</Button>
                                </Stack>
                            ) : (
                                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                                    <Switch checked={ledOn} disabled={pending === "leds"} onChange={(_, on) => setLed(on)} slotProps={{ input: { "aria-label": "Voyant du module Wi-Fi" } }} />
                                    <Typography variant="body2">{ledOn ? "Allumé" : "Éteint"}</Typography>
                                </Stack>
                            )}
                        </SettingsSection>
                    </>
                ),
            }}
        >
            {info && (
                <Stack spacing={1.5}>
                    <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                        <IconButton
                            onClick={() => changeTarget(-0.5)}
                            aria-label={`Baisser la température de ${name}`}
                            disabled={shownTarget === undefined || shownTarget <= MIN_TEMPERATURE}
                            sx={{ width: 56, height: 56, border: 1, borderColor: "divider" }}
                        >
                            <Remove />
                        </IconButton>
                        <Box sx={{ textAlign: "center" }}>
                            <Typography
                                variant="value" component="p" sx={{ opacity: power ? 1 : 0.6 }}
                                aria-live="polite"
                                aria-label={shownTarget !== undefined && !Number.isNaN(shownTarget) ? `Température demandée : ${formatNumber(shownTarget)} °C` : "Température demandée inconnue"}
                            >
                                {shownTarget !== undefined && !Number.isNaN(shownTarget) ? `${formatNumber(shownTarget)}\u00a0°C` : "—"}
                            </Typography>
                        </Box>
                        <IconButton
                            onClick={() => changeTarget(0.5)}
                            aria-label={`Monter la température de ${name}`}
                            disabled={shownTarget === undefined || shownTarget >= MAX_TEMPERATURE}
                            sx={{ width: 56, height: 56, border: 1, borderColor: "divider" }}
                        >
                            <Add />
                        </IconButton>
                    </Stack>
                    {sensors.length > 0 && (
                        <Stack direction="row" sx={{ justifyContent: "center", flexWrap: "wrap", columnGap: 2, rowGap: 0.5, color: "text.secondary" }}>
                            {sensors.map((reading) => (
                                <Tooltip key={reading.label} title={reading.label}>
                                    <Box
                                        aria-label={`${reading.label} : ${reading.value}`}
                                        sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, whiteSpace: "nowrap", fontSize: 14, "& svg": { fontSize: 17, opacity: 0.8 } }}
                                    >
                                        {reading.icon}{reading.value}
                                    </Box>
                                </Tooltip>
                            ))}
                        </Stack>
                    )}
                </Stack>
            )}
        </DeviceCard>
    );
}
