import React, { useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { Close, Fullscreen, Login, Map as MapIcon, Refresh } from "@mui/icons-material";

import { errorMessage, vacuumApi, VacuumMap as MapData } from "./api";
import IsoMap from "./map/IsoMap";

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

const Dot = ({ color, ring }: { color: string; ring?: boolean }) => (
    <Box component="span" sx={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", bgcolor: color, verticalAlign: "middle", mr: 0.5,
        border: ring ? "2px solid #fff" : "none", boxShadow: `0 0 6px ${color}` }} />
);

/**
 * The map of the robot, read on demand (it comes from the Xiaomi cloud), drawn
 * in 3D or from above: rooms, walls and furniture, path of the last cleaning,
 * the dock and the robot.
 */
export default function VacuumMap({ id, name, onSignIn }: { id: string; name: string; onSignIn: (then: () => void) => void }) {
    const [map, setMap] = useState<MapData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<{ message: string; signIn?: boolean } | null>(null);
    const [large, setLarge] = useState(false);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            setMap(await vacuumApi.map(id));
        } catch (e: any) {
            const status = e?.response?.status;
            setError({
                message: status === 404 && typeof e?.response?.data === "string" ? e.response.data : errorMessage(e, "Impossible de lire la carte."),
                signIn: status === 401,
            });
        } finally {
            setLoading(false);
        }
    };

    if (!map?.scene) {
        return (
            <Stack spacing={1.5} sx={{ alignItems: "flex-start" }}>
                {map?.format === "roborock" && (
                    <Alert severity="info">L’affichage de la carte de ce modèle n’est pas encore pris en charge (elle reste disponible dans l’API).</Alert>
                )}
                {error && <Alert severity={error.signIn ? "info" : "error"} sx={{ width: "100%" }}>{error.message}</Alert>}
                {error?.signIn ? (
                    <Button variant="contained" startIcon={<Login />} onClick={() => onSignIn(load)}>Se connecter au compte Xiaomi</Button>
                ) : (
                    <Button variant="outlined" startIcon={loading ? <CircularProgress size={18} /> : <MapIcon />} onClick={load} disabled={loading}>
                        {loading ? "Chargement de la carte…" : "Afficher la carte"}
                    </Button>
                )}
            </Stack>
        );
    }

    const legend = (
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
            <Dot color="#38bdf8" ring />Robot
            <Box component="span" sx={{ ml: 1.5 }}><Dot color="#4ade80" />Base</Box>
            <Box component="span" sx={{ ml: 1.5 }}>Lue à {time(map.updatedAt)} · faites glisser pour tourner</Box>
        </Typography>
    );

    return (
        <Stack spacing={1}>
            <IsoMap scene={map.scene} />
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.5 }}>
                {legend}
                <Stack direction="row">
                    <Button size="small" startIcon={loading ? <CircularProgress size={16} /> : <Refresh />} onClick={load} disabled={loading}>Actualiser</Button>
                    <Tooltip title="Agrandir">
                        <IconButton size="small" aria-label="Agrandir la carte" onClick={() => setLarge(true)}><Fullscreen /></IconButton>
                    </Tooltip>
                </Stack>
            </Stack>
            {error && <Alert severity="error">{error.message}</Alert>}
            <Dialog open={large} onClose={() => setLarge(false)} fullScreen>
                <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Box sx={{ flex: 1 }}>Carte · {name}</Box>
                    <IconButton aria-label="Fermer la carte" onClick={() => setLarge(false)}><Close /></IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1, pb: 2 }}>
                    <IsoMap scene={map.scene} height="calc(100dvh - 130px)" />
                    {legend}
                </DialogContent>
            </Dialog>
        </Stack>
    );
}
