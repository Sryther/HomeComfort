import React, { useState } from "react";
import {
    Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    IconButton, Stack, Tooltip, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { AcUnit, CleaningServices, Computer, DeleteForever, Fullscreen, Lightbulb, Restore, Theaters } from "@mui/icons-material";

import { errorMessage } from "../devices/cards/api";
import { DeviceKind } from "./homeDevices";
import { TrashedDevice } from "./trash";
import { purgeDevice, restoreDevice } from "./trashActions";
import { RADIUS } from "../theme";

const ICONS: Record<DeviceKind, React.ReactElement> = {
    air: <AcUnit />, light: <Lightbulb />, projector: <Theaters />, screen: <Fullscreen />, vacuum: <CleaningServices />, computer: <Computer />,
};

const relativeFormat = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

/** "aujourd’hui", "hier", "il y a 3 jours"… */
function deletedWhen(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(date) - startOfDay(new Date())) / 86_400_000);
    if (days > -1) return "aujourd’hui";
    if (days > -30) return relativeFormat.format(days, "day");
    return `le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`;
}

const keyOf = (device: TrashedDevice) => `${device.resourcePath}:${device.id}`;

/**
 * The devices in the trash: each can be restored as it was (configuration,
 * room, routines), or deleted for good.
 */
export default function TrashDialog({ open, onClose, devices, loading }: {
    open: boolean;
    onClose: () => void;
    devices: TrashedDevice[];
    loading: boolean;
}) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
    const [busy, setBusy] = useState<string | null>(null);
    const [purging, setPurging] = useState<TrashedDevice | null>(null);
    const [purgeError, setPurgeError] = useState<string | null>(null);

    const restore = async (device: TrashedDevice) => {
        setBusy(keyOf(device));
        await restoreDevice(device.resourcePath, device.id, device.name);
        setBusy(null);
    };

    const purge = async (device: TrashedDevice) => {
        setBusy(keyOf(device));
        setPurgeError(null);
        try {
            await purgeDevice(device.resourcePath, device.id);
            setPurging(null);
        } catch (error) {
            setPurgeError(errorMessage(error, "Le serveur a refusé la suppression."));
        } finally {
            setBusy(null);
        }
    };

    return (
        <>
            <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} scroll="paper">
                <DialogTitle>
                    Corbeille
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        Les équipements supprimés, avec leur configuration. Restaurés, ils retrouvent leur pièce, leurs routines et leurs programmes.
                    </Typography>
                </DialogTitle>
                <DialogContent dividers>
                    {loading && <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress /></Box>}
                    {!loading && devices.length === 0 && <Typography sx={{ color: "text.secondary", py: 2 }}>La corbeille est vide.</Typography>}
                    {!loading && devices.length > 0 && (
                        <Stack component="ul" spacing={1} sx={{ listStyle: "none", m: 0, p: 0 }} aria-label="Équipements dans la corbeille">
                            {devices.map((device) => {
                                const key = keyOf(device);
                                const details = [
                                    device.isBridge ? "avec ses lampes" : device.room || "Sans pièce",
                                    `supprimé ${deletedWhen(device.deletedAt)}`,
                                ].filter(Boolean).join(" · ");
                                return (
                                    <Stack component="li" key={key} direction="row" spacing={1.5}
                                           sx={{ alignItems: "center", border: 1, borderColor: "divider", borderRadius: RADIUS.md, px: 1.5, py: 1, minHeight: 56 }}>
                                        <Box aria-hidden sx={{ color: "text.secondary", display: "flex", "& svg": { fontSize: 22 } }}>{ICONS[device.kind]}</Box>
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Typography sx={{ overflowWrap: "break-word" }}>{device.name}</Typography>
                                            <Typography variant="body2" sx={{ color: "text.secondary" }}>{details}</Typography>
                                        </Box>
                                        <Button size="small" startIcon={busy === key ? <CircularProgress size={14} color="inherit" /> : <Restore />}
                                                disabled={busy !== null} onClick={() => restore(device)}>
                                            Restaurer
                                        </Button>
                                        <Tooltip title="Supprimer définitivement">
                                            <span>
                                                <IconButton aria-label={`Supprimer définitivement ${device.name}`} disabled={busy !== null}
                                                            onClick={() => { setPurgeError(null); setPurging(device); }}>
                                                    <DeleteForever />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                    </Stack>
                                );
                            })}
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button variant="contained" onClick={onClose}>Fermer</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={purging !== null} onClose={busy ? undefined : () => setPurging(null)} maxWidth="xs">
                <DialogTitle>Supprimer définitivement « {purging?.name} » ?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {purging?.isBridge
                            ? "Le pont, ses lampes et leur configuration seront effacés de Helix. Pour les retrouver, il faudra appairer le pont à nouveau."
                            : "L’équipement et l’historique de sa configuration seront effacés de Helix. Pour le retrouver, il faudra l’ajouter à nouveau."}
                    </DialogContentText>
                    {purgeError && <Alert severity="error" sx={{ mt: 2 }}>{purgeError}</Alert>}
                </DialogContent>
                <DialogActions>
                    <Button color="secondary" onClick={() => setPurging(null)} disabled={busy !== null}>Annuler</Button>
                    <Button variant="contained" color="error" disabled={busy !== null} onClick={() => purging && purge(purging)}>
                        Supprimer définitivement
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
