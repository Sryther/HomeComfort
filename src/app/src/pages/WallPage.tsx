import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { Close, Tune } from "@mui/icons-material";
import { useNavigate } from "react-router";

import { groupByRoom, useHomeData } from "../home/homeDevices";
import DeviceTile from "../home/DeviceTile";
import RoutineLauncher from "../home/RoutineLauncher";
import SummaryBar from "../home/SummaryBar";
import { useKeepAwakeSetting } from "../comfort/KeepAwakeContext";

/** The rooms shown on the wall tablet (labels); none chosen: every room. */
const ROOMS_KEY = "helix.wall.rooms";
/** Night: the screen dims after a minute without a touch, from 22:00 to 7:00. */
const NIGHT = { from: 22, to: 7 };
const IDLE_MS = 60_000;

const isNight = (date: Date) => date.getHours() >= NIGHT.from || date.getHours() < NIGHT.to;

function useClock(): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        // On the minute, then every minute.
        let timer: ReturnType<typeof setInterval>;
        const first = setTimeout(() => { setNow(new Date()); timer = setInterval(() => setNow(new Date()), 60_000); }, 60_000 - (Date.now() % 60_000));
        return () => { clearTimeout(first); clearInterval(timer); };
    }, []);
    return now;
}

/** Whether nothing was touched for `delay` ms. */
function useIdle(delay: number): [boolean, () => void] {
    const [idle, setIdle] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const wake = useCallback((event?: Event) => {
        // The touch on the dimmed screen wakes it on its own (see below), once it is over.
        if ((event?.target as Element | null)?.closest?.("[data-helix-wake]")) return;
        setIdle(false);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setIdle(true), delay);
    }, [delay]);
    useEffect(() => {
        wake();
        const events = ["pointerdown", "keydown", "wheel"] as const;
        events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
        return () => {
            clearTimeout(timer.current);
            events.forEach((name) => window.removeEventListener(name, wake));
        };
    }, [wake]);
    return [idle, () => wake()];
}

const readRooms = (): string[] => {
    try {
        const value = JSON.parse(localStorage.getItem(ROOMS_KEY) ?? "[]");
        return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    } catch {
        return [];
    }
};

/**
 * The wall tablet: full screen, the time and the date read from across the
 * room, the routines as big buttons, and the devices of the rooms chosen. The
 * screen stays on; at night it dims after a minute, and a touch wakes it (that
 * touch does nothing else).
 */
export default function WallPage() {
    const navigate = useNavigate();
    const now = useClock();
    const { devices, scenes, order, loading } = useHomeData();
    const rooms = useMemo(() => groupByRoom(devices, order), [devices, order]);
    const [chosen, setChosen] = useState<string[]>(readRooms);
    const [choosing, setChoosing] = useState(false);
    const [idle, wake] = useIdle(IDLE_MS);
    const dimmed = idle && isNight(now);

    // The screen kept on while this page is shown, as it was afterwards.
    const { enabled: keepAwake, toggle: setKeepAwake } = useKeepAwakeSetting();
    const keptBefore = useRef(keepAwake);
    useEffect(() => {
        if (!keptBefore.current) setKeepAwake(true);
        return () => { if (!keptBefore.current) setKeepAwake(false); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const leave = () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
        navigate("/home");
    };
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.fullscreenElement) navigate("/home"); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [navigate]);

    const shownRooms = chosen.length === 0 ? rooms : rooms.filter((room) => chosen.includes(room.label));
    const orderedScenes = [...scenes].sort((a, b) => String(a.name).localeCompare(String(b.name), "fr"));
    const time = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const date = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

    const saveRooms = (next: string[]) => {
        setChosen(next);
        localStorage.setItem(ROOMS_KEY, JSON.stringify(next));
    };

    return (
        <Box sx={{ minHeight: "100dvh", bgcolor: "background.default", px: { xs: 2, sm: 4 }, py: { xs: 2, sm: 3 }, pb: "calc(24px + env(safe-area-inset-bottom))" }}>
            <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 2, mb: 3 }}>
                <Box>
                    <Typography component="p" sx={{ fontSize: { xs: "4rem", sm: "5.5rem" }, fontWeight: 700, lineHeight: 1, letterSpacing: -2, fontVariantNumeric: "tabular-nums" }}>
                        {time}
                    </Typography>
                    <Typography variant="h6" component="p" sx={{ color: "text.secondary", fontWeight: 500, mt: 1, "&::first-letter": { textTransform: "uppercase" } }}>
                        {date}
                    </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                    <Tooltip title="Pièces affichées">
                        <IconButton onClick={() => setChoosing(true)} aria-label="Choisir les pièces affichées" sx={{ width: 52, height: 52, border: 1, borderColor: "divider" }}>
                            <Tune />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Quitter le mode tablette">
                        <IconButton onClick={leave} aria-label="Quitter le mode tablette" sx={{ width: 52, height: 52, border: 1, borderColor: "divider" }}>
                            <Close />
                        </IconButton>
                    </Tooltip>
                </Stack>
            </Stack>

            {!loading && <Box sx={{ "& p": { fontSize: "1.05rem" } }}><SummaryBar devices={devices} /></Box>}

            {orderedScenes.length > 0 && (
                <Box component="section" aria-label="Routines" sx={{ mb: 4, display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 260px), 1fr))" }}>
                    {orderedScenes.map((scene) => <RoutineLauncher key={scene._id} scene={scene} large />)}
                </Box>
            )}

            <Stack spacing={4}>
                {shownRooms.map((room) => (
                    <Box component="section" key={room.label} aria-label={room.label}>
                        <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{room.label}</Typography>
                        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", alignItems: "stretch" }}>
                            {room.devices.map((device) => <DeviceTile key={`${device.kind}-${device.id}`} device={device} />)}
                        </Box>
                    </Box>
                ))}
            </Stack>

            {/* Night: almost black, the time only; the touch that wakes it is not passed to what is under. */}
            {dimmed && (
                <Box
                    role="button"
                    aria-label="Réveiller l’écran"
                    tabIndex={0}
                    data-helix-wake=""
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); wake(); }}
                    onKeyDown={() => wake()}
                    sx={{ position: "fixed", inset: 0, zIndex: (theme) => theme.zIndex.modal + 1, bgcolor: "rgba(0,0,0,0.97)", display: "grid", placeItems: "center", cursor: "pointer" }}
                >
                    <Typography component="p" sx={{ color: "rgba(255,255,255,0.35)", fontSize: "6rem", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{time}</Typography>
                </Box>
            )}

            <Dialog open={choosing} onClose={() => setChoosing(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Pièces affichées</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" sx={{ color: "text.secondary", mb: 1.5 }}>
                        Sans choix, toutes les pièces sont affichées. Ce choix est propre à cet écran.
                    </Typography>
                    <Stack>
                        {rooms.map((room) => (
                            <FormControlLabel
                                key={room.label}
                                control={<Checkbox checked={chosen.includes(room.label)} onChange={(_, checked) => saveRooms(checked ? [...chosen, room.label] : chosen.filter((r) => r !== room.label))} />}
                                label={<Stack direction="row" spacing={1} sx={{ alignItems: "center" }}><span>{room.label}</span><Chip size="small" label={room.devices.length} /></Stack>}
                                sx={{ minHeight: 44 }}
                            />
                        ))}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    {chosen.length > 0 && <Button color="secondary" onClick={() => saveRooms([])}>Toutes les pièces</Button>}
                    <Button variant="contained" onClick={() => setChoosing(false)}>Fermer</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
