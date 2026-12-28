import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { Close, Fullscreen, Login, Map as MapIcon, Refresh } from "@mui/icons-material";

import { errorMessage, vacuumApi, VacuumMap as MapData } from "./api";
import IsoMap from "./map/IsoMap";
import { live as liveStream } from "../../live/live";

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

const Dot = ({ color, ring }: { color: string; ring?: boolean }) => (
    <Box component="span" sx={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", bgcolor: color, verticalAlign: "middle", mr: 0.5,
        border: ring ? "2px solid #fff" : "none", boxShadow: `0 0 6px ${color}` }} />
);

/** While the robot cleans, how often the map is asked again. */
const LIVE_INTERVAL = 10000;

/**
 * The map of the robot (it comes from the Xiaomi cloud), drawn in 3D or from
 * above: rooms and furniture, path of the cleaning, the dock and the robot.
 * Read on demand, or, `live`, at once and again every 10 seconds while the
 * robot cleans.
 */
export default function VacuumMap({ id, name, onSignIn, live = false }: {
    id: string;
    name: string;
    onSignIn: (then: () => void) => void;
    live?: boolean;
}) {
    const [map, setMap] = useState<MapData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<{ message: string; signIn?: boolean } | null>(null);
    const [large, setLarge] = useState(false);
    const running = useRef(false);

    const load = useCallback(async (quiet = false) => {
        if (running.current) return;
        running.current = true;
        if (!quiet) setLoading(true);
        try {
            setMap(await vacuumApi.map(id, live));
            setError(null);
        } catch (e: any) {
            const status = e?.response?.status;
            setError({
                message: errorMessage(e, "Impossible de lire la carte."),
                signIn: status === 401,
            });
        } finally {
            running.current = false;
            setLoading(false);
        }
    }, [id, live]);

    // Live: pushed by the server when the live stream works (one download for
    // every screen); otherwise read at once, then every 10 seconds while the page is shown.
    const signInNeeded = !!error?.signIn;
    const [liveAvailable, setLiveAvailable] = useState(() => liveStream.available());
    useEffect(() => liveStream.onStatus(setLiveAvailable), []);
    useEffect(() => {
        if (!live || signInNeeded || !liveAvailable) return;
        return liveStream.subscribe(`/cleaning/roborocks/devices/${id}/map?live=true`, (state) => {
            if (state.ok) {
                setMap(state.data as MapData);
                setError(null);
            } else {
                setError({ message: state.message ?? "Impossible de lire la carte.", signIn: state.status === 401 });
            }
        });
    }, [id, live, signInNeeded, liveAvailable]);
    useEffect(() => {
        if (!live || signInNeeded || liveAvailable) return;
        load();
        const timer = window.setInterval(() => { if (!document.hidden) load(true); }, LIVE_INTERVAL);
        const onShow = () => { if (!document.hidden) load(true); };
        document.addEventListener("visibilitychange", onShow);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onShow);
        };
    }, [live, signInNeeded, liveAvailable, load]);

    if (!map?.scene) {
        if (live && !error && map?.format !== "roborock") {
            return (
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary", py: 1 }}>
                    <CircularProgress size={16} /><Typography variant="body2">Chargement de la carte…</Typography>
                </Stack>
            );
        }
        return (
            <Stack spacing={1.5} sx={{ alignItems: "flex-start" }}>
                {map?.format === "roborock" && (
                    <Alert severity="info">L’affichage de la carte de ce modèle n’est pas encore pris en charge (elle reste disponible dans l’API).</Alert>
                )}
                {error && <Alert severity={error.signIn ? "info" : "error"} sx={{ width: "100%" }}>{error.message}</Alert>}
                {error?.signIn ? (
                    <Button variant={live ? "outlined" : "contained"} startIcon={<Login />} onClick={() => onSignIn(() => load())}>Se connecter au compte Xiaomi</Button>
                ) : (
                    <Button variant="outlined" startIcon={loading ? <CircularProgress size={18} /> : <MapIcon />} onClick={() => load()} disabled={loading}>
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
            <Box component="span" sx={{ ml: 1.5 }}>
                {live ? <><Dot color="#ef4444" />En direct · {time(map.updatedAt)}</> : <>Lue à {time(map.updatedAt)} · faites glisser pour tourner</>}
            </Box>
        </Typography>
    );

    return (
        <Stack spacing={1}>
            <IsoMap scene={map.scene} />
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 0.5 }}>
                {legend}
                <Stack direction="row">
                    {!live && <Button size="small" startIcon={loading ? <CircularProgress size={16} /> : <Refresh />} onClick={() => load()} disabled={loading}>Actualiser</Button>}
                    <Tooltip title="Agrandir">
                        <IconButton size="small" aria-label="Agrandir la carte" onClick={() => setLarge(true)}><Fullscreen /></IconButton>
                    </Tooltip>
                </Stack>
            </Stack>
            {error && (live
                ? <Typography variant="caption" sx={{ color: "warning.main" }}>Carte non actualisée : {error.message}</Typography>
                : <Alert severity="error">{error.message}</Alert>)}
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
