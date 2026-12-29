import React, { useState } from "react";
import {
    Alert,
    Box,
    Button,
    ButtonBase,
    Card,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    Drawer,
    IconButton,
    Stack,
    Tooltip,
    Typography,
    useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { DeleteOutlined, Edit, Tune, WifiOff } from "@mui/icons-material";

import ResourceEditorDialog, { EditableResource } from "../../ui/resource-editor/ResourceEditorDialog";
import { Reach } from "./hooks";
import { useServerReachable } from "../../comfort/useServerReachable";
import { trashDevice } from "../../home/trashActions";
import { errorMessage } from "./api";

/** How the state of a device is shown: its color follows its meaning. */
export type Tone = "on" | "off" | "busy" | "offline" | "neutral";

const TONE_COLOR: Record<Tone, string> = {
    on: "primary.main",
    off: "text.secondary",
    busy: "warning.main",
    offline: "warning.main",
    neutral: "text.secondary",
};

export interface DeviceStatus {
    text: string;
    tone: Tone;
}

export interface DeviceDetails {
    /** Technical information (address, port…), as label/value pairs. */
    information: Array<[string, React.ReactNode]>;
    /** Advanced settings (modes, color…). */
    settings?: React.ReactNode;
    /** Settings shown even when the device does not answer (e.g. how to renew its access). */
    access?: React.ReactNode;
    /** The resource edited by "Modifier". */
    resource: EditableResource;
}

export interface DeviceCardProps {
    icon: React.ReactElement;
    name: string;
    room?: string;
    status: DeviceStatus;
    reach: Reach;
    /** Main control, next to the name (e.g. an on/off switch). */
    headerAction?: React.ReactNode;
    /** What the card shows (state, readings, map…). */
    children?: React.ReactNode;
    /** The buttons of the card: always at its bottom, whatever the height of the row. */
    actions?: React.ReactNode;
    details: DeviceDetails;
}

/** Bottom sheet on phones, dialog elsewhere. */
function DetailsSheet({ open, onClose, title, subtitle, children, actions }: {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: React.ReactNode;
    children: React.ReactNode;
    actions: React.ReactNode;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down("sm"));

    if (phone) {
        return (
            <Drawer
                anchor="bottom"
                open={open}
                onClose={onClose}
                slotProps={{ paper: { sx: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "90dvh", backgroundImage: "none", pb: "env(safe-area-inset-bottom)" } } }}
            >
                <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.5 }} />
                <Box sx={{ px: 2.5, pt: 1.5 }}>
                    <Typography variant="h6">{title}</Typography>
                    {subtitle}
                </Box>
                <Box sx={{ px: 2.5, py: 2, overflowY: "auto" }}>{children}</Box>
                <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", px: 2.5, pb: 2 }}>{actions}</Stack>
            </Drawer>
        );
    }

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" scroll="paper">
            <DialogTitle>
                {title}
                {subtitle}
            </DialogTitle>
            <DialogContent dividers>{children}</DialogContent>
            <DialogActions>{actions}</DialogActions>
        </Dialog>
    );
}

/**
 * The card of a device: the same layout for every type of device. Its name and
 * state, written in plain words, then its main controls; the technical
 * information and the advanced settings are in its details.
 */
export default function DeviceCard({ icon, name, room, status, reach, headerAction, children, actions, details }: DeviceCardProps) {
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [editorOpen, setEditorOpen] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const serverReachable = useServerReachable();
    const offline = reach === "offline";
    // When the server itself does not answer, the device is not to blame.
    const shownStatus: DeviceStatus = offline
        ? { text: serverReachable ? "Injoignable" : "En attente du serveur", tone: "offline" }
        : status;

    const remove = async () => {
        setDeleting(true);
        setDeleteError(null);
        try {
            // The card goes away with the reload of the list.
            await trashDevice(details.resource.path, details.resource.id, name);
            setConfirmDelete(false);
        } catch (error) {
            setDeleteError(errorMessage(error, "Le serveur a refusé la suppression."));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Card
            variant="outlined"
            sx={{
                height: "100%",
                display: "flex",
                flexDirection: "column",
                borderRadius: "16px",
                backgroundImage: "none",
                borderColor: shownStatus.tone === "on" ? "rgba(56,189,248,0.35)" : "divider",
                transition: "border-color .2s",
            }}
        >
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", p: 1.5, pb: 1 }}>
                <ButtonBase
                    onClick={() => setDetailsOpen(true)}
                    aria-label={`${name} : ${shownStatus.text}. Afficher les détails`}
                    sx={{ flex: 1, minWidth: 0, justifyContent: "flex-start", textAlign: "left", borderRadius: 2, p: 0.5, gap: { xs: 1.25, sm: 1.5 } }}
                >
                    <Box
                        aria-hidden
                        sx={{
                            width: { xs: 40, sm: 44 },
                            height: { xs: 40, sm: 44 },
                            flexShrink: 0,
                            borderRadius: "50%",
                            display: "grid",
                            placeItems: "center",
                            bgcolor: shownStatus.tone === "on" ? "rgba(56,189,248,0.16)" : "rgba(255,255,255,0.06)",
                            color: TONE_COLOR[shownStatus.tone],
                            "& svg": { fontSize: 24 },
                        }}
                    >
                        {offline ? <WifiOff /> : icon}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle1" component="h3" sx={{ lineHeight: 1.3, overflowWrap: "break-word", fontSize: { xs: 15, sm: 16 } }}>{name}</Typography>
                        <Typography variant="body2" sx={{ color: TONE_COLOR[shownStatus.tone], fontWeight: 500 }} aria-live="polite">
                            {shownStatus.text}
                        </Typography>
                    </Box>
                </ButtonBase>
                {!offline && headerAction}
                <Tooltip title="Détails et réglages">
                    <IconButton onClick={() => setDetailsOpen(true)} aria-label={`Détails et réglages de ${name}`} sx={{ width: 44, height: 44 }}>
                        <Tune />
                    </IconButton>
                </Tooltip>
            </Stack>

            <Box sx={{ px: 2, pb: 2, flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-start" }}>
                {offline ? (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        {serverReachable
                            ? "L’équipement ne répond pas. Helix réessaie automatiquement ; vérifiez qu’il est branché et connecté."
                            : "Le serveur Helix ne répond pas : l’état de l’équipement s’affichera dès son retour."}
                    </Typography>
                ) : (
                    <>
                        {children}
                        {actions && (
                            // Pushed down: the buttons of the cards of a row stay aligned at the bottom.
                            <Box sx={{ mt: "auto", pt: children ? 1.5 : 0 }}>{actions}</Box>
                        )}
                    </>
                )}
            </Box>

            <DetailsSheet
                open={detailsOpen}
                onClose={() => setDetailsOpen(false)}
                title={name}
                subtitle={
                    <Stack direction="row" spacing={1} sx={{ mt: 0.75, alignItems: "center", flexWrap: "wrap" }}>
                        <Typography variant="body2" sx={{ color: TONE_COLOR[shownStatus.tone], fontWeight: 500 }}>{shownStatus.text}</Typography>
                        <Chip size="small" label={room ? room : "Sans pièce"} variant="outlined" />
                    </Stack>
                }
                actions={
                    <>
                        <Button color="error" startIcon={<DeleteOutlined />} sx={{ mr: "auto" }}
                                onClick={() => { setDetailsOpen(false); setDeleteError(null); setConfirmDelete(true); }}>
                            Supprimer
                        </Button>
                        <Button startIcon={<Edit />} onClick={() => { setDetailsOpen(false); setEditorOpen(true); }}>Modifier</Button>
                        <Button variant="contained" onClick={() => setDetailsOpen(false)}>Fermer</Button>
                    </>
                }
            >
                {((details.settings && !offline) || details.access) && (
                    <>
                        <Stack spacing={2.5}>
                            {!offline && details.settings}
                            {details.access}
                        </Stack>
                        <Divider sx={{ my: 2.5 }} />
                    </>
                )}
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Informations</Typography>
                <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 2, rowGap: 0.75 }}>
                    {details.information.filter(([, value]) => value !== undefined && value !== null && value !== "").map(([label, value]) => (
                        <React.Fragment key={label}>
                            <Typography component="dt" variant="body2" sx={{ color: "text.secondary" }}>{label}</Typography>
                            <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: "break-word" }}>{value}</Typography>
                        </React.Fragment>
                    ))}
                </Box>
                <Typography variant="body2" sx={{ color: "text.secondary", mt: 2 }}>
                    « Modifier » permet de changer le nom, la pièce et la configuration, et de revenir à une configuration précédente.
                </Typography>
            </DetailsSheet>

            {editorOpen && (
                <ResourceEditorDialog
                    open={editorOpen}
                    resource={details.resource}
                    title="Modifier l’équipement"
                    onClose={() => setEditorOpen(false)}
                />
            )}

            <Dialog open={confirmDelete} onClose={deleting ? undefined : () => setConfirmDelete(false)} maxWidth="xs">
                <DialogTitle>Supprimer « {name} » ?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        L’équipement est mis à la corbeille : il disparaît de l’accueil, et les routines et les programmes
                        ne le commandent plus. Vous pourrez le restaurer depuis la corbeille, avec sa configuration.
                    </DialogContentText>
                    {deleteError && <Alert severity="error" sx={{ mt: 2 }}>{deleteError}</Alert>}
                </DialogContent>
                <DialogActions>
                    <Button color="secondary" onClick={() => setConfirmDelete(false)} disabled={deleting}>Annuler</Button>
                    <Button variant="contained" color="error" onClick={remove} disabled={deleting} startIcon={<DeleteOutlined />}>
                        Mettre à la corbeille
                    </Button>
                </DialogActions>
            </Dialog>
        </Card>
    );
}

/** Settings section in the details: a title and its controls. */
export function SettingsSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
    return (
        <Box>
            <Typography variant="subtitle2">{title}</Typography>
            {description && <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>{description}</Typography>}
            <Box sx={{ mt: description ? 0 : 1 }}>{children}</Box>
        </Box>
    );
}
