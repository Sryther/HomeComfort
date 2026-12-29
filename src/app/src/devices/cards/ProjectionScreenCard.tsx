import React, { useEffect, useState } from "react";
import { Box, Button, LinearProgress, Stack, Tooltip, Typography } from "@mui/material";
import { ArrowDownward, ArrowUpward, Fullscreen, Stop } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { screenApi, ScreenPosition } from "./api";
import { useDeviceAction, usePolling } from "./hooks";
import { RADIUS } from "../../theme";

type Move = "down" | "up" | "stop";

/** The position now, moving on from the one read until the estimated end of the move. */
function useLivePosition(read: ScreenPosition | undefined, readAt: number, onArrived: () => void): number | null {
    const [now, setNow] = useState(() => Date.now());
    const moving = read?.state === "moving" && !!read.until;
    useEffect(() => {
        if (!moving) return;
        const timer = setInterval(() => setNow(Date.now()), 500);
        const end = new Date(read!.until!).getTime() - Date.now();
        const arrived = setTimeout(onArrived, Math.max(0, end) + 300);
        return () => { clearInterval(timer); clearTimeout(arrived); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [moving, read?.until]);
    if (!read || read.position === null) return null;
    if (!moving) return read.position;
    const target = read.moving === "down" ? 100 : 0;
    const left = new Date(read.until!).getTime() - readAt;
    const k = left > 0 ? Math.min(1, (now - readAt) / left) : 1;
    return Math.round(read.position + (target - read.position) * k);
}

/**
 * The screen does not report its position: the server estimates it from the
 * last command it sent and the travel time of the screen.
 */
export default function ProjectionScreenCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: read, setData, refresh, updatedAt: readAt } = usePolling<ScreenPosition>(
        () => screenApi.position(id), 10000, { topic: `/projection-screen/lumene/${id}/position` });
    const { pending, run } = useDeviceAction(name);
    const position = useLivePosition(read, readAt, refresh);

    const move = (command: Move) => run(command, async () => {
        // At once on the card: the server's answer then gives the estimated end of the move.
        if (read && command !== "stop") setData({ ...read, state: "moving", moving: command });
        const next = await (command === "down" ? screenApi.down(id) : command === "up" ? screenApi.up(id) : screenApi.stop(id));
        if (next && typeof next === "object") setData(next);
    }, {
        failure: command === "down" ? "descendre la toile" : command === "up" ? "remonter la toile" : "arrêter la toile",
    });

    const state = read?.state ?? "unknown";
    const statusText = !read ? "Chargement…"
        : state === "moving" ? `${read.moving === "down" ? "Descend" : "Remonte"}… ${position ?? 0}\u00a0%`
        : state === "down" ? "Descendue"
        : state === "up" ? "Remontée"
        : state === "partial" ? `Arrêtée à ${position}\u00a0%`
        : "Position inconnue";
    // The usual next move is the most visible.
    const down = state === "down" || (state === "moving" && read?.moving === "down");

    return (
        <DeviceCard
            busy={pending !== null}
            actions={
                <Stack direction="row" spacing={1}>
                    <Button variant={down ? "outlined" : "tonal"} size="large" startIcon={<ArrowDownward />} onClick={() => move("down")} disabled={pending !== null} fullWidth sx={{ minHeight: 52 }}>
                        Descendre
                    </Button>
                    <Tooltip title="Arrêter">
                        <span>
                            <Button variant="outlined" size="large" aria-label={`Arrêter ${name}`} onClick={() => move("stop")} disabled={pending !== null} sx={{ minHeight: 52, minWidth: 56, px: 0 }}>
                                <Stop />
                            </Button>
                        </span>
                    </Tooltip>
                    <Button variant={down ? "tonal" : "outlined"} size="large" startIcon={<ArrowUpward />} onClick={() => move("up")} disabled={pending !== null} fullWidth sx={{ minHeight: 52 }}>
                        Monter
                    </Button>
                </Stack>
            }
            icon={<Fullscreen />}
            name={name}
            room={device.room}
            reach="online"
            status={{ text: statusText, tone: state === "moving" ? "busy" : state === "down" || state === "partial" ? "on" : "neutral" }}
            details={{
                resource: { path: "projection-screen/lumene", id, name },
                information: [
                    ["Port série", data.serialPortPath],
                    ["Durée de course", `${read?.travelTime ?? data.travelTime ?? 30}\u00a0s`],
                ],
            }}
        >
            {position !== null && (
                <Box>
                    <LinearProgress
                        variant="determinate"
                        value={position}
                        aria-label={`Toile descendue à ${position} %`}
                        sx={{ height: 8, borderRadius: RADIUS.sm, "& .MuiLinearProgress-bar": { transition: "transform .5s linear" } }}
                    />
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>Position estimée</Typography>
                </Box>
            )}
        </DeviceCard>
    );
}
