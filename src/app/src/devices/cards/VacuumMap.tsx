import React, { useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import { Login, Map as MapIcon, Refresh } from "@mui/icons-material";

import { errorMessage, vacuumApi, VacuumMap as MapData } from "./api";

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/**
 * The map of the robot, read on demand (it comes from the Xiaomi cloud):
 * rooms with their names, the path of the last cleaning, the base and the robot.
 */
export default function VacuumMap({ id, onSignIn }: { id: string; onSignIn: (then: () => void) => void }) {
    const [map, setMap] = useState<MapData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<{ message: string; signIn?: boolean } | null>(null);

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

    if (!map || map.format !== "image" || !map.image) {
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

    return (
        <Stack spacing={1}>
            <Box sx={{ position: "relative", width: "100%", mx: "auto",
                borderRadius: 2, overflow: "hidden", bgcolor: "rgba(255,255,255,0.03)" }}>
                <img
                    src={`data:image/png;base64,${map.image}`}
                    alt={`Carte du robot : ${(map.rooms ?? []).map((room) => room.name).join(", ") || "pièces non nommées"}`}
                    style={{ display: "block", width: "100%", height: "auto", imageRendering: "pixelated" }}
                />
                {(map.rooms ?? []).map((room) => (
                    <Typography key={room.id} variant="caption" aria-hidden sx={{
                        position: "absolute", left: `${room.x}%`, top: `${room.y}%`, transform: "translate(-50%, -50%)",
                        px: 0.75, borderRadius: 1, bgcolor: "rgba(15,23,42,0.72)", color: "#fff", fontWeight: 600, whiteSpace: "nowrap", pointerEvents: "none",
                    }}>
                        {room.name}
                    </Typography>
                ))}
            </Box>
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.5 }}>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    <Box component="span" sx={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", bgcolor: "#29b6f6", border: "2px solid #fff", mr: 0.5, verticalAlign: "middle" }} />
                    Robot
                    <Box component="span" sx={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", bgcolor: "#4caf50", ml: 1.5, mr: 0.5, verticalAlign: "middle" }} />
                    Base · lue à {time(map.updatedAt)}
                </Typography>
                <Button size="small" startIcon={loading ? <CircularProgress size={16} /> : <Refresh />} onClick={load} disabled={loading}>Actualiser</Button>
            </Stack>
            {error && <Alert severity="error">{error.message}</Alert>}
        </Stack>
    );
}
