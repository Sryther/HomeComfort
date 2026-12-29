import React, { useEffect, useState } from "react";
import {
    Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography,
    useMediaQuery, useTheme,
} from "@mui/material";
import { ArrowDownward, ArrowUpward, VerticalAlignTop } from "@mui/icons-material";
import { toast } from "react-toastify";

import { DeviceKind, deviceKey, EMPTY_ORDER, groupByRoom, HomeDevice, HomeOrder, Room, saveHomeOrder } from "./homeDevices";
import { RADIUS } from "../theme";

const KIND_LABEL: Record<DeviceKind, string> = {
    air: "Climatisation",
    light: "Lumière",
    computer: "Ordinateur",
    screen: "Écran de projection",
    projector: "Vidéoprojecteur",
    vacuum: "Aspirateur",
};

/** The list with the item at `index` moved to `to`. */
function moved<T>(list: T[], index: number, to: number): T[] {
    if (to < 0 || to >= list.length || to === index) return list;
    const next = [...list];
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    return next;
}

/** Up, down, and (for the rooms) to the top: buttons big enough for a finger. */
function MoveButtons({ name, index, count, onMove, top = false }: {
    name: string;
    index: number;
    count: number;
    onMove: (to: number) => void;
    top?: boolean;
}) {
    return (
        <Stack direction="row" sx={{ flexShrink: 0 }}>
            {top && (
                <Tooltip title="Tout en haut">
                    <span>
                        <IconButton aria-label={`Mettre ${name} en premier`} disabled={index === 0} onClick={() => onMove(0)} sx={{ width: 44, height: 44 }}>
                            <VerticalAlignTop />
                        </IconButton>
                    </span>
                </Tooltip>
            )}
            <IconButton aria-label={`Monter ${name}`} disabled={index === 0} onClick={() => onMove(index - 1)} sx={{ width: 44, height: 44 }}>
                <ArrowUpward />
            </IconButton>
            <IconButton aria-label={`Descendre ${name}`} disabled={index === count - 1} onClick={() => onMove(index + 1)} sx={{ width: 44, height: 44 }}>
                <ArrowDownward />
            </IconButton>
        </Stack>
    );
}

/**
 * Chooses the order of the rooms on the home page, and of the devices in each
 * room. Saved by the server: the same order on every screen.
 */
export default function OrganizeDialog({ open, onClose, devices, order, onSaved }: {
    open: boolean;
    onClose: () => void;
    devices: HomeDevice[];
    order: HomeOrder;
    onSaved: (order: HomeOrder) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down("sm"));
    const [rooms, setRooms] = useState<Room[]>([]);
    const [saving, setSaving] = useState(false);

    // Starts from the order shown.
    useEffect(() => {
        if (open) setRooms(groupByRoom(devices, order));
    }, [open, devices, order]);

    const moveRoom = (index: number, to: number) => setRooms((current) => moved(current, index, to));
    const moveDevice = (roomIndex: number, index: number, to: number) => setRooms((current) =>
        current.map((room, i) => (i === roomIndex ? { ...room, devices: moved(room.devices, index, to) } : room)));

    const save = async (next: HomeOrder, message: string) => {
        setSaving(true);
        try {
            onSaved(await saveHomeOrder(next));
            toast.success(message);
            onClose();
        } catch {
            // The client already shows a notification.
        } finally {
            setSaving(false);
        }
    };

    const saveChosen = () => save({
        rooms: rooms.map((room) => room.name),
        devices: rooms.flatMap((room) => room.devices.map(deviceKey)),
    }, "Ordre enregistré");

    return (
        <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={phone} scroll="paper">
            <DialogTitle>Organiser l’affichage</DialogTitle>
            <DialogContent dividers>
                <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
                    L’ordre des pièces, puis des équipements dans chaque pièce, sur la page Maison. Il est le même sur tous les écrans.
                </Typography>
                <Stack spacing={2}>
                    {rooms.map((room, roomIndex) => (
                        <Box key={room.label} component="section" aria-label={room.label} sx={{ border: 1, borderColor: "divider", borderRadius: RADIUS.lg, overflow: "hidden" }}>
                            <Stack direction="row" sx={{ alignItems: "center", gap: 1, pl: 2, pr: 0.5, py: 0.5, bgcolor: "surface.subtle" }}>
                                <Typography variant="subtitle1" component="h3" sx={{ flex: 1, minWidth: 0, fontWeight: 700, overflowWrap: "break-word" }}>
                                    {roomIndex + 1}. {room.label}
                                </Typography>
                                <MoveButtons name={room.label} index={roomIndex} count={rooms.length} onMove={(to) => moveRoom(roomIndex, to)} top />
                            </Stack>
                            <Stack component="ol" sx={{ listStyle: "none", m: 0, p: 0 }}>
                                {room.devices.map((device, index) => (
                                    <Stack
                                        component="li"
                                        key={deviceKey(device)}
                                        direction="row"
                                        sx={{ alignItems: "center", gap: 1, pl: 2, pr: 0.5, py: 0.25, borderTop: 1, borderColor: "divider" }}
                                    >
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Typography variant="body1" sx={{ overflowWrap: "break-word" }}>{device.name}</Typography>
                                            <Typography variant="caption" sx={{ color: "text.secondary" }}>{KIND_LABEL[device.kind]}</Typography>
                                        </Box>
                                        {room.devices.length > 1 && (
                                            <MoveButtons name={device.name} index={index} count={room.devices.length} onMove={(to) => moveDevice(roomIndex, index, to)} />
                                        )}
                                    </Stack>
                                ))}
                            </Stack>
                        </Box>
                    ))}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
                <Button color="inherit" onClick={() => save(EMPTY_ORDER, "Ordre par défaut rétabli")} disabled={saving} sx={{ mr: "auto" }}>
                    Ordre par défaut
                </Button>
                <Button onClick={onClose} disabled={saving}>Annuler</Button>
                <Button variant="contained" onClick={saveChosen} disabled={saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}>
                    Enregistrer
                </Button>
            </DialogActions>
        </Dialog>
    );
}
