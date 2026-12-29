import React, { useEffect, useState } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography } from "@mui/material";
import { Computer, PowerSettingsNew } from "@mui/icons-material";
import { toast } from "react-toastify";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { computerApi, errorMessage } from "./api";
import { useDeviceAction, usePolling } from "./hooks";

/** How long a computer is shown as starting after being woken up, or stopping after a shutdown. */
const STARTING_DURATION_MS = 3 * 60 * 1000;
const STOPPING_DURATION_MS = 3 * 60 * 1000;

export default function ComputerCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: alive, reach, refresh } = usePolling(() => computerApi.alive(id), 5000, { topic: `/network/endpoints/${id}/alive`, parse: (d) => d === true });
    const { pending, run } = useDeviceAction(name, refresh);
    const [startingSince, setStartingSince] = useState<number | null>(null);
    const [stoppingSince, setStoppingSince] = useState<number | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [stopping, setStopping] = useState(false);
    const canShutDown = Boolean(data.shutdownPort) && Boolean(data.ip4 || data.ip6);

    useEffect(() => { if (alive) setStartingSince(null); }, [alive]);
    useEffect(() => { if (alive === false) setStoppingSince(null); }, [alive]);
    useEffect(() => {
        if (stoppingSince === null) return;
        const timer = setTimeout(() => setStoppingSince(null), STOPPING_DURATION_MS);
        return () => clearTimeout(timer);
    }, [stoppingSince]);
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

    const shutDown = async () => {
        setConfirming(false);
        setStopping(true);
        try {
            await computerApi.shutdown(id);
            toast.success(`${name} : arrêt demandé.`);
            setStoppingSince(Date.now());
            refresh();
        } catch (error) {
            // The server says why: service not listening, token refused…
            toast.error(`${name} : ${errorMessage(error, "impossible de l’éteindre.")}`);
        } finally {
            setStopping(false);
        }
    };

    const starting = startingSince !== null && !alive;
    const shuttingDown = stoppingSince !== null && alive === true;
    const statusText = alive === undefined ? "Chargement…"
        : shuttingDown ? "Arrêt en cours…"
        : alive ? "Allumé" : starting ? "Démarrage en cours…" : "Éteint";

    return (
        <DeviceCard
            busy={pending !== null || stopping}
            actions={alive === true ? canShutDown && (
                <Button
                    variant="outlined"
                    size="large"
                    startIcon={<PowerSettingsNew />}
                    onClick={() => setConfirming(true)}
                    disabled={stopping}
                    fullWidth
                    sx={{ minHeight: 52 }}
                >
                    {shuttingDown ? "Relancer l’arrêt" : "Éteindre"}
                </Button>
            ) : alive === false && (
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
            status={{ text: statusText, tone: alive === undefined ? "neutral" : shuttingDown || (!alive && starting) ? "busy" : alive ? "on" : "off" }}
            details={{
                resource: { path: "network/endpoints", id, name },
                information: [
                    ["Adresse IPv4", data.ip4],
                    ["Adresse IPv6", data.ip6],
                    ["Adresse MAC", data.mac],
                    ["Port Wake-on-LAN", data.port],
                    ["Diffusion IPv4", data.gateway4],
                    ["Port du service d’arrêt", data.shutdownPort],
                    ["Jeton du service d’arrêt", data.shutdownToken ? "Enregistré (chiffré)" : data.shutdownPort ? "Aucun" : undefined],
                ],
            }}
        >
            {alive && !canShutDown && (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Pour l’éteindre depuis Helix, renseignez le port de son service d’arrêt dans ses réglages.
                </Typography>
            )}
            <Dialog open={confirming} onClose={() => setConfirming(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Éteindre {name} ?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        Les applications ouvertes sur l’ordinateur seront fermées ; un travail non enregistré peut être perdu.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirming(false)}>Annuler</Button>
                    <Button variant="contained" color="error" onClick={shutDown} startIcon={<PowerSettingsNew />}>Éteindre</Button>
                </DialogActions>
            </Dialog>
        </DeviceCard>
    );
}
