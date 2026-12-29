import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Chip, Skeleton, Stack, Typography } from "@mui/material";
import { Add, DeleteOutlined, SwapVert } from "@mui/icons-material";

import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import DeviceTile from "../home/DeviceTile";
import RoutineLauncher from "../home/RoutineLauncher";
import { groupByRoom, NO_ROOM_LABEL, useHomeData } from "../home/homeDevices";
import AddDeviceDialog from "../devices/add/AddDeviceDialog";
import RoutineBuilder from "../automation/RoutineBuilder";
import SummaryBar from "../home/SummaryBar";
import OrganizeDialog from "../home/OrganizeDialog";
import { KeepAwakeSwitch } from "../comfort/KeepAwakeContext";
import TrashDialog from "../home/TrashDialog";
import { useTrash } from "../home/trash";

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

/** Narrowest width of a card, and space between cards (px). */
const CARD_MIN_WIDTH = 320;
const GAP = 16;

/** Number of columns of cards that fit in the page. */
function useColumns() {
    const ref = useRef<HTMLDivElement>(null);
    const [columns, setColumns] = useState(1);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const update = () => setColumns(Math.max(1, Math.floor((element.clientWidth + GAP) / (CARD_MIN_WIDTH + GAP))));
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return { ref, columns };
}

/** Whether a row that scrolls sideways has more to show on its left or its right. */
function useScrollEdges() {
    // A callback ref: the row only appears once the rooms are loaded.
    const [element, setElement] = useState<HTMLDivElement | null>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    useLayoutEffect(() => {
        if (!element) return;
        const update = () => {
            const left = element.scrollLeft > 1;
            const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
            setEdges((current) => (current.left === left && current.right === right ? current : { left, right }));
        };
        update();
        element.addEventListener("scroll", update, { passive: true });
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => { element.removeEventListener("scroll", update); observer.disconnect(); };
    }, [element]);
    return { ref: setElement, edges };
}

export default function HomePage() {
    const { devices, scenes, order, setOrder, loading, failures } = useHomeData();
    const rooms = useMemo(() => groupByRoom(devices, order), [devices, order]);
    const [organizing, setOrganizing] = useState(false);
    const [adding, setAdding] = useState(false);
    const [creatingRoutine, setCreatingRoutine] = useState(false);
    const trash = useTrash();
    const [trashOpen, setTrashOpen] = useState(false);
    const { ref: roomsGrid, columns } = useColumns();
    const { ref: roomTabs, edges } = useScrollEdges();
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
        <Page title="Maison" subtitle="Vos routines et vos équipements, pièce par pièce." right={(
            <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                <Button variant="outlined" startIcon={<Add />} onClick={() => setAdding(true)} sx={{ minHeight: 40 }}>
                    Ajouter
                </Button>
                {devices.length > 1 && (
                    <Button variant="outlined" startIcon={<SwapVert />} onClick={() => setOrganizing(true)} sx={{ minHeight: 40 }}>
                        Organiser
                    </Button>
                )}
                <KeepAwakeSwitch />
            </Stack>
        )}>
            {!loading && <SummaryBar devices={devices} />}

            {failures > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    Certains équipements n’ont pas pu être chargés. Ils réapparaîtront dès que le serveur les retrouvera.
                </Alert>
            )}

            {orderedScenes.length > 0 && (
                <Box component="section" aria-labelledby="home-routines" sx={{ mb: 4 }}>
                    <Typography id="home-routines" variant="h6" component="h2" sx={{ mb: 1.5 }}>Routines</Typography>
                    <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 230px), 1fr))" }}>
                        {orderedScenes.map((scene) => <RoutineLauncher key={scene._id} scene={scene} />)}
                    </Box>
                </Box>
            )}

            {!loading && orderedScenes.length === 0 && devices.length > 1 && (
                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 3, flexWrap: "wrap", rowGap: 1 }}>
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        Lancez plusieurs équipements d’un geste : « Cinéma », « Je pars », « Bonne nuit »…
                    </Typography>
                    <Button size="small" startIcon={<Add />} onClick={() => setCreatingRoutine(true)}>Créer une routine</Button>
                </Stack>
            )}

            {rooms.length > 1 && (
                <Stack
                    ref={roomTabs}
                    direction="row"
                    spacing={1}
                    role="tablist"
                    aria-label="Pièces"
                    sx={{
                        mb: 3, overflowX: "auto", pb: 0.5, mx: { xs: -2, sm: 0 }, px: { xs: 2, sm: 0 }, scrollbarWidth: "none",
                        // Fading edges: more rooms to see that way.
                        maskImage: `linear-gradient(to right, ${edges.left ? "transparent, #000 40px" : "#000"}, ${edges.right ? "#000 calc(100% - 56px), transparent" : "#000"})`,
                    }}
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
                <EmptyState title="Aucun équipement" description="Les équipements ajoutés à Helix apparaîtront ici, regroupés par pièce." actionLabel="Ajouter un équipement" onAction={() => setAdding(true)} />
            )}

            {/*
              * The rooms side by side: each takes as many columns as it has devices
              * (up to a whole row), and the small ones fill the gaps.
              */}
            <Box ref={roomsGrid} sx={{
                display: "grid",
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                gridAutoFlow: "row dense",
                columnGap: `${GAP}px`,
                rowGap: 4,
                alignItems: "start",
            }}>
                {shownRooms.map((room) => {
                    const span = Math.min(columns, room.devices.length);
                    return (
                    <Box component="section" key={room.label} aria-label={room.label} sx={{ gridColumn: `span ${span}`, minWidth: 0 }}>
                        <Stack direction="row" sx={{ alignItems: "baseline", mb: 1.5, minWidth: 0, flexWrap: "wrap", columnGap: 1 }}>
                            <Typography variant="h6" component="h2" sx={{ minWidth: 0, overflowWrap: "break-word" }}>{room.label}</Typography>
                            <Typography variant="body2" sx={{ color: "text.secondary", whiteSpace: "nowrap" }}>
                                {room.devices.length} équipement{room.devices.length > 1 ? "s" : ""}
                            </Typography>
                        </Stack>
                        {room.name === "" && (
                            <Typography variant="body2" sx={{ color: "text.secondary", mt: -1, mb: 1.5 }}>
                                Pour ranger un équipement dans une pièce, ouvrez ses détails puis « Modifier ».
                            </Typography>
                        )}
                        <Box sx={{ display: "grid", gap: `${GAP}px`, gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))`, alignItems: "stretch" }}>
                            {room.devices.map((device) => <DeviceTile key={`${device.kind}-${device.id}`} device={device} />)}
                        </Box>
                    </Box>
                    );
                })}
            </Box>

            {/* Discreet: only when something was deleted. */}
            {trash.devices.length > 0 && (
                <Stack direction="row" sx={{ justifyContent: "flex-end", mt: 4 }}>
                    <Button size="small" color="inherit" startIcon={<DeleteOutlined />} onClick={() => setTrashOpen(true)}
                            sx={{ color: "text.secondary" }}>
                        Corbeille ({trash.devices.length})
                    </Button>
                </Stack>
            )}

            <TrashDialog open={trashOpen} onClose={() => setTrashOpen(false)} devices={trash.devices} loading={trash.loading} />
            <RoutineBuilder open={creatingRoutine} onClose={() => setCreatingRoutine(false)} devices={devices} scenes={scenes} />
            <AddDeviceDialog open={adding} onClose={() => setAdding(false)} defaultRoom={filter !== ALL_ROOMS && filter !== NO_ROOM_LABEL ? filter : undefined} />
            <OrganizeDialog open={organizing} onClose={() => setOrganizing(false)} devices={devices} order={order} onSaved={setOrder} />
        </Page>
    );
}
