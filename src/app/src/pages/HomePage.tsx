import React, { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, Skeleton, Stack, Typography } from "@mui/material";

import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import DeviceTile from "../home/DeviceTile";
import RoutineLauncher from "../home/RoutineLauncher";
import { groupByRoom, useHomeData } from "../home/homeDevices";
import { KeepAwakeSwitch } from "../comfort/KeepAwakeContext";

/** The room shown, kept between visits (a wall tablet usually stays on one room). */
const ROOM_FILTER_KEY = "helix.home.room";
const ALL_ROOMS = "*";

/** Grid of cards: 1 column on phones, 2 on portrait tablets, 3 or 4 on wide screens. */
export const cardGridSx = {
    display: "grid",
    gap: 2,
    gridTemplateColumns: {
        xs: "1fr",
        sm: "repeat(2, minmax(0, 1fr))",
        lg: "repeat(3, minmax(0, 1fr))",
        xl: "repeat(4, minmax(0, 1fr))",
    },
    alignItems: "stretch",
} as const;

export default function HomePage() {
    const { devices, scenes, loading, failures } = useHomeData();
    const rooms = useMemo(() => groupByRoom(devices), [devices]);
    const [filter, setFilter] = useState<string>(() => localStorage.getItem(ROOM_FILTER_KEY) ?? ALL_ROOMS);

    // Forget a room that no longer exists.
    useEffect(() => {
        if (!loading && filter !== ALL_ROOMS && !rooms.some((room) => room.label === filter)) setFilter(ALL_ROOMS);
    }, [loading, rooms, filter]);

    const chooseRoom = (label: string) => {
        setFilter(label);
        localStorage.setItem(ROOM_FILTER_KEY, label);
    };

    const shownRooms = filter === ALL_ROOMS ? rooms : rooms.filter((room) => room.label === filter);
    const orderedScenes = [...scenes].sort((a, b) => String(a.name).localeCompare(String(b.name), "fr"));

    return (
        <Page title="Maison" subtitle="Vos routines et vos équipements, pièce par pièce." right={<KeepAwakeSwitch />}>
            {failures > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    Certains équipements n’ont pas pu être chargés. Ils réapparaîtront dès que le serveur les retrouvera.
                </Alert>
            )}

            {orderedScenes.length > 0 && (
                <Box component="section" aria-labelledby="home-routines" sx={{ mb: 4 }}>
                    <Typography id="home-routines" variant="h6" component="h2" sx={{ mb: 1.5 }}>Routines</Typography>
                    <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" } }}>
                        {orderedScenes.map((scene) => <RoutineLauncher key={scene._id} scene={scene} />)}
                    </Box>
                </Box>
            )}

            {rooms.length > 1 && (
                <Stack
                    direction="row"
                    spacing={1}
                    role="tablist"
                    aria-label="Pièces"
                    sx={{ mb: 3, overflowX: "auto", pb: 0.5, mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 }, scrollbarWidth: "none" }}
                >
                    {[ALL_ROOMS, ...rooms.map((room) => room.label)].map((label) => (
                        <Chip
                            key={label}
                            role="tab"
                            aria-selected={filter === label}
                            label={label === ALL_ROOMS ? "Toutes les pièces" : label}
                            color={filter === label ? "primary" : "default"}
                            variant={filter === label ? "filled" : "outlined"}
                            onClick={() => chooseRoom(label)}
                            sx={{ height: 40, px: 0.5, fontSize: 15, fontWeight: filter === label ? 700 : 500, flexShrink: 0 }}
                        />
                    ))}
                </Stack>
            )}

            {loading && (
                <Box sx={cardGridSx}>
                    {[0, 1, 2, 3].map((i) => <Skeleton key={i} variant="rounded" height={180} />)}
                </Box>
            )}

            {!loading && devices.length === 0 && (
                <EmptyState title="Aucun équipement" description="Les équipements ajoutés à Helix apparaîtront ici, regroupés par pièce." />
            )}

            <Stack spacing={4}>
                {shownRooms.map((room) => (
                    <Box component="section" key={room.label} aria-label={room.label}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: "baseline", mb: 1.5 }}>
                            <Typography variant="h6" component="h2">{room.label}</Typography>
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                {room.devices.length} équipement{room.devices.length > 1 ? "s" : ""}
                            </Typography>
                        </Stack>
                        {room.name === "" && (
                            <Typography variant="body2" sx={{ color: "text.secondary", mt: -1, mb: 1.5 }}>
                                Pour ranger un équipement dans une pièce, ouvrez ses détails puis « Modifier ».
                            </Typography>
                        )}
                        <Box sx={cardGridSx}>
                            {room.devices.map((device) => <DeviceTile key={`${device.kind}-${device.id}`} device={device} />)}
                        </Box>
                    </Box>
                ))}
            </Stack>
        </Page>
    );
}
