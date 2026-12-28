import React, { useEffect, useState } from "react";
import {
    Alert,
    Badge,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    IconButton,
    List,
    ListItem,
    ListItemIcon,
    ListItemText,
    Stack,
    Tooltip,
    Typography,
} from "@mui/material";
import { CheckCircle, ErrorOutlined, InfoOutlined, Notifications, NotificationsActive, WarningAmber } from "@mui/icons-material";
import { toast } from "react-toastify";

import { currentSubscription, disablePush, enablePush, notificationsApi, pushUnsupportedReason } from "../../live/notifications";
import { errorMessage } from "../../devices/cards/api";
import { markAllSeen, useNotifications } from "./store";

const ICONS = {
    error: <ErrorOutlined color="error" />,
    warning: <WarningAmber color="warning" />,
    success: <CheckCircle color="success" />,
    info: <InfoOutlined color="info" />,
};

const timeFormat = new Intl.DateTimeFormat("fr", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Reception on this device, when the app is closed. */
function ThisDevice() {
    const unsupported = pushUnsupportedReason();
    const [id, setId] = useState<string | null | undefined>(undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        currentSubscription().then(setId).catch(() => setId(null));
    }, []);

    const act = async (action: () => Promise<void>) => {
        setBusy(true);
        setError(null);
        try {
            await action();
        } catch (e: any) {
            setError(e?.response ? errorMessage(e, "La demande au serveur a échoué.") : e?.message ?? "Impossible d’activer les notifications.");
        } finally {
            setBusy(false);
        }
    };

    if (unsupported) {
        return <Alert severity="info">Les notifications ne s’affichent que dans l’app ouverte. {unsupported}</Alert>;
    }
    return (
        <Stack spacing={1.5}>
            {id ? (
                <Alert severity="success" icon={<NotificationsActive />}>Cet appareil reçoit les notifications, même quand Helix est fermé.</Alert>
            ) : (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Recevez la fin des nettoyages et les problèmes du robot sur cet appareil, même quand Helix est fermé.
                </Typography>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                {id ? (
                    <>
                        <Button variant="outlined" disabled={busy} onClick={() => act(async () => {
                            await notificationsApi.test(id);
                            toast.info("Notification de test envoyée : elle s’affiche quand Helix n’est pas à l’écran.");
                        })}>Envoyer un test</Button>
                        <Button color="inherit" disabled={busy} onClick={() => act(async () => { await disablePush(); setId(null); })}>Désactiver</Button>
                    </>
                ) : (
                    <Button variant="contained" disabled={busy || id === undefined} startIcon={<NotificationsActive />}
                        onClick={() => act(async () => setId(await enablePush()))}>
                        Activer sur cet appareil
                    </Button>
                )}
            </Stack>
        </Stack>
    );
}

/** The bell of the page header: the latest notifications, and their reception on this device. */
export default function NotificationBell() {
    const { items, unread } = useNotifications();
    const [open, setOpen] = useState(false);

    const close = () => {
        setOpen(false);
        markAllSeen();
    };

    return (
        <>
            <Tooltip title="Notifications">
                <IconButton aria-label={unread ? `Notifications, ${unread} nouvelle${unread > 1 ? "s" : ""}` : "Notifications"} onClick={() => setOpen(true)} size="large">
                    <Badge color="error" badgeContent={unread} max={9}>
                        <Notifications />
                    </Badge>
                </IconButton>
            </Tooltip>
            <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
                <DialogTitle>Notifications</DialogTitle>
                <DialogContent dividers>
                    {items.length === 0 ? (
                        <Typography variant="body2" sx={{ color: "text.secondary", py: 2 }}>
                            Aucune notification ces 30 derniers jours. Helix prévient à la fin d’un nettoyage et quand le robot signale un problème.
                        </Typography>
                    ) : (
                        <List dense disablePadding sx={{ mb: 1 }}>
                            {items.map((n) => (
                                <ListItem key={n.id} disableGutters sx={{ alignItems: "flex-start" }}>
                                    <ListItemIcon sx={{ minWidth: 40, mt: 0.5 }}>{ICONS[n.severity ?? "info"]}</ListItemIcon>
                                    <ListItemText
                                        primary={n.title}
                                        secondary={<><Box component="span" sx={{ display: "block" }}>{n.body}</Box>{timeFormat.format(new Date(n.at))}</>}
                                        slotProps={{ primary: { sx: { fontWeight: 600 } } }}
                                    />
                                </ListItem>
                            ))}
                        </List>
                    )}
                    <Divider sx={{ my: 2 }} />
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>Sur cet appareil</Typography>
                    <ThisDevice />
                </DialogContent>
                <DialogActions>
                    <Button onClick={close}>Fermer</Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
