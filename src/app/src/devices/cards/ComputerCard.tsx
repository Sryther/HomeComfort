import React, { useEffect, useState } from "react";
import { Button, Typography } from "@mui/material";
import { Computer, PowerSettingsNew } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { computerApi } from "./api";
import { useDeviceAction, usePolling } from "./hooks";

/** How long a computer is shown as starting after being woken up. */
const STARTING_DURATION_MS = 3 * 60 * 1000;

export default function ComputerCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: alive, reach, refresh } = usePolling(() => computerApi.alive(id), 5000, { topic: `/network/endpoints/${id}/alive`, parse: (d) => d === true });
    const { pending, run } = useDeviceAction(name, refresh);
    const [startingSince, setStartingSince] = useState<number | null>(null);

    useEffect(() => { if (alive) setStartingSince(null); }, [alive]);
    useEffect(() => {
        if (startingSince === null) return;
        const timer = setTimeout(() => setStartingSince(null), STARTING_DURATION_MS);
        return () => clearTimeout(timer);
    }, [startingSince]);

    const wake = async () => {
        // The magic packet is sent 3 times: it is lost easily.
        const ok = await run("wake", async () => {
            for (let i = 0; i < 3; i++) await computerApi.wake(id);
        }, { success: "démarrage demandé", failure: "envoyer la demande de démarrage" });
        if (ok) setStartingSince(Date.now());
    };

    const starting = startingSince !== null && !alive;
    const statusText = alive === undefined ? "Chargement…" : alive ? "Allumé" : starting ? "Démarrage en cours…" : "Éteint";

    return (
        <DeviceCard
            busy={pending !== null}
            actions={alive === false && (
                <Button
                    variant="tonal"
                    size="large"
                    startIcon={<PowerSettingsNew />}
                    onClick={wake}
                    disabled={pending === "wake"}
                    fullWidth
                    sx={{ minHeight: 52 }}
                >
                    {starting ? "Relancer le démarrage" : "Allumer"}
                </Button>
            )}
            icon={<Computer />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: alive === undefined ? "neutral" : alive ? "on" : starting ? "busy" : "off" }}
            details={{
                resource: { path: "network/endpoints", id, name },
                information: [
                    ["Adresse IPv4", data.ip4],
                    ["Adresse IPv6", data.ip6],
                    ["Adresse MAC", data.mac],
                    ["Port Wake-on-LAN", data.port],
                    ["Diffusion IPv4", data.gateway4],
                ],
            }}
        >
            {alive && (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    L’ordinateur est allumé. Il s’éteint depuis l’ordinateur lui-même.
                </Typography>
            )}
        </DeviceCard>
    );
}
