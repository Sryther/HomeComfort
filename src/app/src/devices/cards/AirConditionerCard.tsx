import React, { useEffect, useState } from "react";
import { Box, Button, IconButton, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { AcUnit, Add, Air, Autorenew, LocalFireDepartment, Opacity, Remove } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection } from "./DeviceCard";
import { airApi } from "./api";
import { useDebouncedSender, useDeviceAction, usePolling } from "./hooks";
import { formatNumber } from "./format";

const MODES: Array<{ value: string; label: string; icon: React.ReactElement }> = [
    { value: "HOT", label: "Chauffage", icon: <LocalFireDepartment /> },
    { value: "COLD", label: "Froid", icon: <AcUnit /> },
    { value: "AUTO", label: "Auto", icon: <Autorenew /> },
    { value: "FAN", label: "Ventilation", icon: <Air /> },
    { value: "DEHUMDID", label: "Déshumidification", icon: <Opacity /> },
];

/** Special modes; a combination is written "A/B" by the air conditioner. */
const SPECIAL_MODES: Array<{ value: string; label: string; description: string }> = [
    { value: "", label: "Aucun", description: "Fonctionnement normal." },
    { value: "ECONO", label: "Éco", description: "Consomme moins, chauffe ou refroidit plus doucement." },
    { value: "POWERFUL", label: "Puissant", description: "Atteint la température plus vite, pendant 20 minutes." },
    { value: "STREAMER", label: "Purification", description: "Purifie l’air." },
    { value: "ECONO/STREAMER", label: "Éco + purification", description: "" },
    { value: "POWERFUL/STREAMER", label: "Puissant + purification", description: "" },
];

/** Range accepted by the air conditioner. */
const MIN_TEMPERATURE = 10;
const MAX_TEMPERATURE = 32;

export const modeLabel = (mode?: string): string =>
    MODES.find((m) => m.value === mode || (m.value === "AUTO" && /^AUTO\d?$/.test(mode ?? "")))?.label ?? "";

const specialModeLabel = (specialMode?: string): string =>
    SPECIAL_MODES.find((m) => m.value === (specialMode ?? ""))?.label ?? specialMode ?? "";

export default function AirConditionerCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: info, setData, reach, refresh } = usePolling(() => airApi.information(id));
    const { pending, run } = useDeviceAction(name, refresh);
    const control = info?.acControl ?? {};
    const sensor = info?.acSensor ?? {};
    const power: boolean = control.power === true;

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
        // Turn off the current special modes, then turn on the chosen ones.
        for (const current of String(control.specialMode ?? "").split("/").filter(Boolean)) {
            await airApi.setValues(id, { specialMode: current, specialModeActive: false });
        }
        for (const next of specialMode.split("/").filter(Boolean)) {
            await airApi.setValues(id, { specialMode: next, specialModeActive: true });
        }
    }, { success: `mode spécial : ${specialModeLabel(specialMode).toLowerCase()}`, failure: "changer le mode spécial" });

    const statusText = !info ? "Chargement…" : power
        ? [`Allumée`, modeLabel(control.mode), control.specialMode ? specialModeLabel(control.specialMode) : ""].filter(Boolean).join(" · ")
        : "Éteinte";

    const sensors = [
        sensor.indoorTemperature !== undefined ? `Intérieur ${formatNumber(sensor.indoorTemperature)} °C` : null,
        sensor.outdoorTemperature !== undefined ? `Extérieur ${formatNumber(sensor.outdoorTemperature)} °C` : null,
        sensor.indoorHumidity !== undefined && sensor.indoorHumidity !== "-" ? `Humidité ${sensor.indoorHumidity} %` : null,
    ].filter(Boolean).join(" · ");

    return (
        <DeviceCard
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
                        <SettingsSection title="Mode">
                            <ToggleButtonGroup
                                color="primary"
                                exclusive
                                value={MODES.some((m) => m.value === control.mode) ? control.mode : /^AUTO/.test(control.mode ?? "") ? "AUTO" : null}
                                onChange={(_, mode) => mode && setMode(mode)}
                                disabled={pending === "mode"}
                                sx={{ flexWrap: "wrap", gap: 1, "& .MuiToggleButton-root": { border: 1, borderColor: "divider", borderRadius: "12px !important", px: 1.5, minHeight: 48, gap: 1 } }}
                            >
                                {MODES.map((mode) => <ToggleButton key={mode.value} value={mode.value}>{mode.icon}{mode.label}</ToggleButton>)}
                            </ToggleButtonGroup>
                        </SettingsSection>
                        <SettingsSection title="Mode spécial" description={SPECIAL_MODES.find((m) => m.value === (control.specialMode ?? ""))?.description}>
                            <ToggleButtonGroup
                                color="primary"
                                exclusive
                                value={control.specialMode ?? ""}
                                onChange={(_, mode) => mode !== null && setSpecialMode(mode)}
                                disabled={pending === "special"}
                                sx={{ flexWrap: "wrap", gap: 1, "& .MuiToggleButton-root": { border: 1, borderColor: "divider", borderRadius: "12px !important", px: 1.5, minHeight: 48 } }}
                            >
                                {SPECIAL_MODES.map((mode) => <ToggleButton key={mode.value} value={mode.value}>{mode.label}</ToggleButton>)}
                            </ToggleButtonGroup>
                        </SettingsSection>
                        <SettingsSection title="Voyants lumineux" description="Les voyants de l’appareil, à éteindre la nuit par exemple.">
                            <Stack direction="row" spacing={1}>
                                <Button variant="outlined" disabled={pending === "leds"} onClick={() => run("leds", () => airApi.setLeds(id, true), { success: "voyants allumés", failure: "allumer les voyants" })}>Allumer</Button>
                                <Button variant="outlined" disabled={pending === "leds"} onClick={() => run("leds", () => airApi.setLeds(id, false), { success: "voyants éteints", failure: "éteindre les voyants" })}>Éteindre</Button>
                            </Stack>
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
                            <Typography sx={{ fontSize: 36, fontWeight: 700, lineHeight: 1.1, opacity: power ? 1 : 0.6 }} aria-live="polite">
                                {shownTarget !== undefined && !Number.isNaN(shownTarget) ? `${formatNumber(shownTarget)} °C` : "—"}
                            </Typography>
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>Température demandée</Typography>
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
                    {sensors && <Typography variant="body2" sx={{ color: "text.secondary", textAlign: "center" }}>{sensors}</Typography>}
                </Stack>
            )}
        </DeviceCard>
    );
}
