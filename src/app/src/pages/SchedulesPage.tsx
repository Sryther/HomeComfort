import React, { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Card,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    Skeleton,
    Stack,
    Switch,
    Tooltip,
    Typography,
} from "@mui/material";
import { Add, DeleteOutlined, Edit, Schedule as ScheduleIcon } from "@mui/icons-material";
import { toast } from "react-toastify";

import ApiClient from "../api-client";
import { toastWithUndo } from "../toasts/undoToast";
import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import { useHomeData } from "../home/homeDevices";
import { useTrash } from "../home/trash";
import { describeAction, isAboutTrashedDevice } from "../automation/actions";
import ScheduleWizard, { Schedule } from "../automation/ScheduleWizard";
import { useSchedules } from "../automation/schedules";
import { describeCron, formatNextRun } from "../automation/when";

export default function SchedulesPage() {
    const { devices, scenes } = useHomeData();
    const { devices: trashed } = useTrash();
    const { schedules, setSchedules, loading, failed, reload } = useSchedules();
    const [editing, setEditing] = useState<Schedule | undefined>(undefined);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [deleting, setDeleting] = useState<Schedule | null>(null);

    const open = (schedule?: Schedule) => {
        setEditing(schedule);
        setWizardOpen(true);
    };

    const toggle = async (schedule: Schedule, enabled: boolean, undoable = true) => {
        setSchedules((list) => list.map((s) => (s._id === schedule._id ? { ...s, enabled } : s)));
        try {
            await ApiClient.getInstance().put(`/schedule/${schedule._id}`, { enabled });
            if (!enabled && undoable) toastWithUndo("Programme mis en pause.", () => toggle(schedule, true, false));
            else toast.success(enabled ? "Programme réactivé." : "Programme mis en pause.");
        } catch {
            toast.error(enabled ? "Le programme n’a pas pu être réactivé." : "Le programme n’a pas pu être mis en pause.");
        }
        reload();
    };

    /** Creates again a deleted schedule, as it was (under a new identifier). */
    const recreate = async (schedule: Schedule) => {
        const { _id, nextRun, __v, ...copy } = schedule as Schedule & { __v?: number };
        try {
            await ApiClient.getInstance().post("/schedule", copy);
            toast.success("Programme rétabli.");
        } catch {
            toast.error("Le programme n’a pas pu être rétabli.");
        }
        reload();
    };

    const remove = async () => {
        if (!deleting) return;
        const removed = deleting;
        try {
            await ApiClient.getInstance().delete(`/schedule/${removed._id}`);
            toastWithUndo("Programme supprimé.", () => recreate(removed));
        } catch {
            toast.error("Le programme n’a pas pu être supprimé.");
        }
        setDeleting(null);
        reload();
    };

    const sorted = [...schedules].sort((a, b) =>
        (a.enabled === false ? 1 : 0) - (b.enabled === false ? 1 : 0)
        || String(a.nextRun ?? "").localeCompare(String(b.nextRun ?? "")));

    return (
        <Page
            title="Programmes"
            subtitle="Les actions qui se lancent toutes seules, aux jours et à l’heure choisis."
            right={<Button variant="contained" startIcon={<Add />} onClick={() => open()} sx={{ minHeight: 44 }}>Nouveau programme</Button>}
        >
            {failed && <Alert severity="warning" sx={{ mb: 2 }}>Les programmes n’ont pas pu être chargés.</Alert>}

            {loading && <Stack spacing={1.5}>{[0, 1].map((i) => <Skeleton key={i} variant="rounded" height={96} />)}</Stack>}

            {!loading && !failed && schedules.length === 0 && (
                <EmptyState
                    title="Aucun programme"
                    description="Un programme lance une routine ou une action tout seul, par exemple « En semaine à 7 h 00, lancer la routine Réveil »."
                    actionLabel="Créer un programme"
                    onAction={() => open()}
                />
            )}

            <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", lg: "repeat(2, minmax(0, 1fr))" } }}>
                {sorted.map((schedule) => {
                    const enabled = schedule.enabled !== false;
                    const inTrash = isAboutTrashedDevice(schedule.action, devices, trashed);
                    return (
                        <Card key={schedule._id} variant="outlined" sx={{ p: 2, opacity: enabled ? 1 : 0.7 }}>
                            <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
                                <ScheduleIcon sx={{ color: enabled ? "primary.main" : "text.secondary", mt: 0.25 }} aria-hidden />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography variant="subtitle1" sx={{ lineHeight: 1.3 }}>{describeCron(schedule.cronExpression)}</Typography>
                                    <Typography variant="body1" sx={{ overflowWrap: "break-word" }}>{describeAction(schedule.action, inTrash ? trashed : devices, scenes)}</Typography>
                                    <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
                                        {inTrash ? "Équipement à la corbeille : ce programme ne fait rien tant qu’il n’est pas restauré."
                                            : !enabled ? "En pause" : schedule.nextRun ? `Prochaine fois : ${formatNextRun(schedule.nextRun)}` : ""}
                                    </Typography>
                                </Box>
                                <Switch
                                    checked={enabled}
                                    onChange={(_, checked) => toggle(schedule, checked)}
                                    slotProps={{ input: { "aria-label": enabled ? "Mettre en pause" : "Réactiver" } }}
                                />
                            </Stack>
                            <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", mt: 1 }}>
                                <Button startIcon={<Edit />} onClick={() => open(schedule)}>Modifier</Button>
                                <Tooltip title="Supprimer">
                                    <IconButton onClick={() => setDeleting(schedule)} aria-label="Supprimer le programme" sx={{ width: 44, height: 44 }}>
                                        <DeleteOutlined />
                                    </IconButton>
                                </Tooltip>
                            </Stack>
                        </Card>
                    );
                })}
            </Box>

            <ScheduleWizard open={wizardOpen} onClose={() => setWizardOpen(false)} devices={devices} scenes={scenes} schedule={editing} />

            <Dialog open={deleting !== null} onClose={() => setDeleting(null)}>
                <DialogTitle>Supprimer ce programme ?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {deleting && `${describeCron(deleting.cronExpression)} : ${describeAction(deleting.action, devices, scenes)}.`}
                        {" "}Pour l’arrêter un moment seulement, mettez-le plutôt en pause.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDeleting(null)}>Annuler</Button>
                    <Button color="error" variant="contained" onClick={remove}>Supprimer</Button>
                </DialogActions>
            </Dialog>
        </Page>
    );
}
