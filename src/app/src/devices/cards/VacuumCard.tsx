import React from "react";
import { Box, Button, LinearProgress, Stack, Typography } from "@mui/material";
import { CleaningServices, EvStation, Pause, PlayArrow, Stop } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { vacuumApi } from "./api";
import { useDeviceAction, usePolling } from "./hooks";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function VacuumCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: state, reach, refresh } = usePolling(() => vacuumApi.state(id), 10000);
    const { pending, run } = useDeviceAction(name, refresh);
    const battery: number | undefined = typeof state?.batteryLevel === "number" ? state.batteryLevel : undefined;
    const cleaning = state?.cleaning === true;
    const charging = state?.charging === true;

    const statusText = !state ? "Chargement…"
        : [cleaning ? "En nettoyage" : charging ? "En charge" : "À l’arrêt", battery !== undefined ? `${battery} %` : null].filter(Boolean).join(" · ");

    const goHome = () => run("dock", async () => {
        // It has to stop before going back to its base.
        await vacuumApi.control(id, "app_stop");
        await wait(3000);
        await vacuumApi.control(id, "app_charge");
    }, { success: "retour à la base", failure: "renvoyer le robot à sa base" });

    return (
        <DeviceCard
            icon={<CleaningServices />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: !state ? "neutral" : cleaning ? "on" : "off" }}
            details={{
                resource: { path: "cleaning/roborocks/devices", id, name },
                information: [["Adresse IP", data.ip], ["Modèle", data.type]],
            }}
        >
            {state && (
                <Stack spacing={1.5}>
                    {battery !== undefined && (
                        <Box>
                            <Stack direction="row" sx={{ justifyContent: "space-between", mb: 0.5 }}>
                                <Typography variant="body2" sx={{ color: "text.secondary" }}>Batterie</Typography>
                                <Typography variant="body2">{battery} %</Typography>
                            </Stack>
                            <LinearProgress variant="determinate" value={battery} color={battery < 20 ? "warning" : "primary"} sx={{ height: 8, borderRadius: 4 }} aria-label="Niveau de batterie" />
                        </Box>
                    )}
                    {cleaning ? (
                        <Stack direction="row" spacing={1}>
                            <Button variant="outlined" startIcon={<Pause />} onClick={() => run("pause", () => vacuumApi.control(id, "app_pause"), { success: "en pause", failure: "mettre en pause" })} disabled={pending !== null} fullWidth sx={{ minHeight: 48 }}>Pause</Button>
                            <Button variant="outlined" startIcon={<Stop />} onClick={() => run("stop", () => vacuumApi.control(id, "app_stop"), { success: "arrêté", failure: "arrêter le nettoyage" })} disabled={pending !== null} fullWidth sx={{ minHeight: 48 }}>Arrêter</Button>
                            <Button variant="outlined" startIcon={<EvStation />} onClick={goHome} disabled={pending !== null} fullWidth sx={{ minHeight: 48 }}>Base</Button>
                        </Stack>
                    ) : (
                        <Stack direction="row" spacing={1}>
                            <Button variant="contained" size="large" startIcon={<PlayArrow />} onClick={() => run("start", () => vacuumApi.control(id, "app_start"), { success: "nettoyage lancé", failure: "lancer le nettoyage" })} disabled={pending !== null} fullWidth sx={{ minHeight: 52 }}>
                                Nettoyer
                            </Button>
                            {!charging && (
                                <Button variant="outlined" size="large" startIcon={<EvStation />} onClick={goHome} disabled={pending !== null} sx={{ minHeight: 52, flexShrink: 0 }}>
                                    Base
                                </Button>
                            )}
                        </Stack>
                    )}
                </Stack>
            )}
        </DeviceCard>
    );
}
