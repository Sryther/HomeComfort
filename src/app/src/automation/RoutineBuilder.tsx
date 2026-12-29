import React, { useEffect, useMemo, useState } from "react";
import {
    Alert, Autocomplete, Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText,
    DialogTitle, IconButton, Paper, Stack, TextField, Tooltip, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { Add, ArrowBack, ArrowDownward, ArrowUpward, DeleteOutlined, Close } from "@mui/icons-material";
import { toast } from "react-toastify";
import { toastWithUndo } from "../toasts/undoToast";

import ApiClient from "../api-client";
import { HomeDevice } from "../home/homeDevices";
import { notifyResourceUpdated } from "../ui/resource-editor/resourceEvents";
import { errorMessage } from "../devices/cards/api";
import { Action, ActionChoice, actionChoices, ChoiceExtras, describeAction, matchChoice, Scene, sceneRoute } from "./actions";
import { ROUTINE_TEMPLATES, RoutineTemplate } from "./routineTemplates";
import { Schedule } from "./ScheduleWizard";
import { RADIUS } from "../theme";

interface Item {
    uid: number;
    action: Action;
    /** The choice it was made from: its value can then be changed. */
    choice?: ActionChoice;
    value?: number;
}

let nextUid = 1;
const toItem = (action: Action, choices: ActionChoice[]): Item => {
    const matched = matchChoice(action, choices);
    return { uid: nextUid++, action, choice: matched?.choice, value: matched?.value };
};

/** The inputs of the projector models, for the "switch to HDMI1" actions. */
function useProjectorInputs(open: boolean): ChoiceExtras {
    const [extras, setExtras] = useState<ChoiceExtras>({});
    useEffect(() => {
        if (!open || extras.projectorInputs) return;
        ApiClient.getInstance().get("/video-projector/models")
            .then(({ data }) => setExtras({
                projectorInputs: Object.fromEntries((Array.isArray(data) ? data : []).filter((m: any) => m.inputs?.length).map((m: any) => [m.model, m.inputs])),
            }))
            .catch(() => setExtras({ projectorInputs: {} }));
    }, [open, extras.projectorInputs]);
    return extras;
}

function TemplateButton({ title, description, detail, disabled, onClick }: { title: string; description: string; detail: string; disabled?: boolean; onClick: () => void }) {
    return (
        <ButtonBase onClick={onClick} disabled={disabled} sx={{
            flexDirection: "column", alignItems: "flex-start", textAlign: "left", borderRadius: RADIUS.lg, border: 1, borderColor: "divider",
            p: 1.75, width: "100%", gap: 0.5, opacity: disabled ? 0.5 : 1, "&:hover": { bgcolor: "action.hover" },
        }}>
            <Typography variant="subtitle1">{title}</Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>{description}</Typography>
            <Typography variant="caption" sx={{ color: disabled ? "text.secondary" : "primary.main", fontWeight: 600 }}>{detail}</Typography>
        </ButtonBase>
    );
}

/**
 * Creates a routine from a template filled with the devices of the house (or
 * from nothing), or edits one: its name, its actions, their order and their
 * values. The actions of a device run one after the other, in this order.
 */
export default function RoutineBuilder({ open, onClose, devices, scenes, schedules = [], scene }: {
    open: boolean;
    onClose: () => void;
    devices: HomeDevice[];
    scenes: Scene[];
    schedules?: Schedule[];
    /** The routine to edit; none: a new one. */
    scene?: Scene | null;
}) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
    const extras = useProjectorInputs(open);
    // A routine cannot launch itself.
    const choices = useMemo(
        () => actionChoices(devices, scenes.filter((s) => s._id !== scene?._id), extras),
        [devices, scenes, scene?._id, extras],
    );

    const [step, setStep] = useState<"template" | "edit">("template");
    const [name, setName] = useState("");
    const [items, setItems] = useState<Item[]>([]);
    const [adding, setAdding] = useState<ActionChoice | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [nameTouched, setNameTouched] = useState(false);

    useEffect(() => {
        if (!open) return;
        setError(null);
        setNameTouched(false);
        setAdding(null);
        if (scene) {
            setStep("edit");
            setName(scene.name);
            setItems([...(scene.actions ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((a) => toItem(a, choices)));
        } else {
            setStep("template");
            setName("");
            setItems([]);
        }
        // The choices change when the inputs of the projectors arrive: only the opening resets the form.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, scene?._id]);

    const filled = useMemo(
        () => ROUTINE_TEMPLATES.map((template) => ({ template, actions: template.build(devices, extras) })),
        [devices, extras],
    );

    const startFrom = (template: RoutineTemplate | null, actions: Action[] = []) => {
        const taken = new Set(scenes.map((s) => s.name.toLocaleLowerCase("fr")));
        let base = template?.name ?? "";
        if (base && taken.has(base.toLocaleLowerCase("fr"))) base = `${base} 2`;
        setName(base);
        setItems(actions.map((a) => toItem(a, choices)));
        setStep("edit");
    };

    const move = (index: number, delta: number) => setItems((current) => {
        const next = [...current];
        const [item] = next.splice(index, 1);
        next.splice(index + delta, 0, item);
        return next;
    });

    const setValue = (index: number, value: number | undefined) => setItems((current) => current.map((item, i) => {
        if (i !== index || !item.choice) return item;
        const action = value === undefined || Number.isNaN(value) ? item.action : { ...item.choice.build(value), _id: item.action._id };
        return { ...item, value, action };
    }));

    const invalidValue = (item: Item) => !!item.choice?.parameter
        && (item.value === undefined || Number.isNaN(item.value) || item.value < item.choice.parameter.min || item.value > item.choice.parameter.max);

    const nameError = !name.trim() ? "Donnez un nom à la routine." : null;
    const ready = !nameError && items.length > 0 && !items.some(invalidValue);

    const save = async () => {
        setNameTouched(true);
        if (!ready) return;
        setSaving(true);
        setError(null);
        const body = { name: name.trim(), actions: items.map((item, order) => ({ ...item.action, order })) };
        try {
            const client = ApiClient.getInstance();
            const id = scene?._id
                ? (await client.put(`/scene/${scene._id}`, body), scene._id)
                : (await client.post("/scene", body)).data?._id;
            notifyResourceUpdated({ path: "scene", id: id ?? "" });
            toast.success(scene ? "Routine modifiée." : `Routine « ${body.name} » créée.`);
            onClose();
        } catch (e) {
            setError(errorMessage(e, "Le serveur a refusé la routine."));
        } finally {
            setSaving(false);
        }
    };

    const linked = scene ? schedules.filter((s) => s.action?.route === sceneRoute(scene._id)) : [];

    /** Creates again a deleted routine, and the schedules that launched it. */
    const recreateRoutine = async (removed: Scene, launchers: Schedule[]) => {
        const client = ApiClient.getInstance();
        try {
            const { _id, ...copy } = removed as Scene & { __v?: number };
            delete (copy as any).__v;
            const { data: created } = await client.post("/scene", copy);
            for (const schedule of launchers) {
                const { _id: _scheduleId, nextRun, ...rest } = schedule as Schedule & { __v?: number };
                delete (rest as any).__v;
                await client.post("/schedule", { ...rest, action: { ...rest.action, route: sceneRoute(created._id) } });
            }
            notifyResourceUpdated({ path: "scene", id: created._id });
            if (launchers.length) notifyResourceUpdated({ path: "schedule", id: "" });
            toast.success(`Routine « ${removed.name} » rétablie.`);
        } catch {
            toast.error(`La routine « ${removed.name} » n’a pas pu être rétablie.`);
        }
    };

    const remove = async () => {
        if (!scene) return;
        setSaving(true);
        try {
            const client = ApiClient.getInstance();
            // The schedules that launch it would only fail afterwards.
            for (const schedule of linked) await client.delete(`/schedule/${schedule._id}`);
            await client.delete(`/scene/${scene._id}`);
            notifyResourceUpdated({ path: "scene", id: scene._id });
            if (linked.length) notifyResourceUpdated({ path: "schedule", id: "" });
            const removed = { scene, schedules: linked };
            toastWithUndo(`Routine « ${scene.name} » supprimée.`, () => recreateRoutine(removed.scene, removed.schedules));
            setConfirmDelete(false);
            onClose();
        } catch (e) {
            setError(errorMessage(e, "Impossible de supprimer la routine."));
            setConfirmDelete(false);
        } finally {
            setSaving(false);
        }
    };

    const groups = useMemo(() => [...new Set(choices.map((c) => c.group))], [choices]);
    const sortedChoices = useMemo(() => groups.flatMap((g) => choices.filter((c) => c.group === g)), [groups, choices]);

    return (
        <>
            <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} scroll="paper">
                <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    {step === "edit" && !scene && (
                        <Button onClick={() => setStep("template")} startIcon={<ArrowBack />} size="small" disabled={saving}>Retour</Button>
                    )}
                    <Box component="span">{scene ? "Modifier la routine" : step === "template" ? "Nouvelle routine" : "Composer la routine"}</Box>
                </DialogTitle>
                <DialogContent dividers>
                    {step === "template" && (
                        <Stack spacing={1.5}>
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                Partez d’un modèle, rempli avec vos équipements : vous pourrez tout changer avant d’enregistrer.
                            </Typography>
                            <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" } }}>
                                {filled.map(({ template, actions }) => (
                                    <TemplateButton
                                        key={template.key}
                                        title={template.name}
                                        description={template.description}
                                        detail={actions.length ? `${actions.length} action${actions.length > 1 ? "s" : ""}` : "Aucun équipement adapté"}
                                        disabled={actions.length === 0}
                                        onClick={() => startFrom(template, actions)}
                                    />
                                ))}
                                <TemplateButton title="Routine vide" description="Choisissez vous-même chaque action." detail="À composer" onClick={() => startFrom(null)} />
                            </Box>
                        </Stack>
                    )}

                    {step === "edit" && (
                        <Stack spacing={2}>
                            {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
                            <TextField
                                label="Nom"
                                required
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                onBlur={() => setNameTouched(true)}
                                error={nameTouched && !!nameError}
                                helperText={nameTouched && nameError ? nameError : "Il s’affiche sur le bouton de l’accueil."}
                                size="small"
                                fullWidth
                            />

                            <Box>
                                <Typography variant="subtitle2" sx={{ mb: 1 }}>Actions</Typography>
                                {items.length === 0 && (
                                    <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>Ajoutez au moins une action.</Typography>
                                )}
                                <Stack spacing={1} component="ol" sx={{ m: 0, p: 0, listStyle: "none" }}>
                                    {items.map((item, index) => (
                                        <Paper component="li" key={item.uid} variant="outlined" sx={{ p: 1, pl: 1.5, borderRadius: RADIUS.md, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                                            <Typography variant="body2" sx={{ color: "text.secondary", minWidth: 18 }}>{index + 1}.</Typography>
                                            <Typography sx={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "break-word" }}>
                                                {describeAction(item.action, devices, scenes)}
                                            </Typography>
                                            {item.choice?.parameter && (
                                                <TextField
                                                    type="number"
                                                    size="small"
                                                    label={`${item.choice.parameter.label} (${item.choice.parameter.unit})`}
                                                    value={item.value ?? ""}
                                                    onChange={(e) => setValue(index, e.target.value === "" ? undefined : Number(e.target.value))}
                                                    error={invalidValue(item)}
                                                    helperText={invalidValue(item) ? `Entre ${item.choice.parameter.min} et ${item.choice.parameter.max}` : undefined}
                                                    slotProps={{ htmlInput: { min: item.choice.parameter.min, max: item.choice.parameter.max, step: item.choice.parameter.step } }}
                                                    sx={{ width: 130 }}
                                                />
                                            )}
                                            <Stack direction="row" sx={{ ml: "auto" }}>
                                                <Tooltip title="Monter"><span>
                                                    <IconButton size="small" aria-label={`Monter l’action ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUpward fontSize="small" /></IconButton>
                                                </span></Tooltip>
                                                <Tooltip title="Descendre"><span>
                                                    <IconButton size="small" aria-label={`Descendre l’action ${index + 1}`} disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDownward fontSize="small" /></IconButton>
                                                </span></Tooltip>
                                                <Tooltip title="Retirer">
                                                    <IconButton size="small" aria-label={`Retirer l’action ${index + 1}`} onClick={() => setItems((c) => c.filter((_, i) => i !== index))}><Close fontSize="small" /></IconButton>
                                                </Tooltip>
                                            </Stack>
                                        </Paper>
                                    ))}
                                </Stack>
                            </Box>

                            <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                                <Autocomplete
                                    options={sortedChoices}
                                    groupBy={(c) => c.group}
                                    getOptionLabel={(c) => c.label}
                                    isOptionEqualToValue={(a, b) => a.key === b.key}
                                    value={adding}
                                    onChange={(_, choice) => setAdding(choice)}
                                    renderInput={(params) => <TextField {...params} label="Ajouter une action" size="small" />}
                                    noOptionsText="Aucune action"
                                    fullWidth
                                />
                                <Button
                                    variant="outlined"
                                    startIcon={<Add />}
                                    disabled={!adding}
                                    onClick={() => {
                                        if (!adding) return;
                                        setItems((c) => [...c, { uid: nextUid++, action: adding.build(adding.parameter?.initial), choice: adding, value: adding.parameter?.initial }]);
                                        setAdding(null);
                                    }}
                                    sx={{ minHeight: 40, flexShrink: 0 }}
                                >
                                    Ajouter
                                </Button>
                            </Stack>
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                Les équipements sont commandés en même temps ; les actions d’un même équipement, dans l’ordre de la liste.
                            </Typography>
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
                    {scene && (
                        <Button color="error" startIcon={<DeleteOutlined />} onClick={() => setConfirmDelete(true)} disabled={saving} sx={{ mr: "auto" }}>
                            Supprimer
                        </Button>
                    )}
                    <Button color="secondary" onClick={onClose} disabled={saving}>Annuler</Button>
                    {step === "edit" && (
                        <Button variant="contained" onClick={save} disabled={saving || items.length === 0 || items.some(invalidValue)}
                                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}>
                            Enregistrer
                        </Button>
                    )}
                </DialogActions>
            </Dialog>

            <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} maxWidth="xs">
                <DialogTitle>Supprimer « {scene?.name} » ?</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {linked.length
                            ? `Les ${linked.length > 1 ? `${linked.length} programmes qui la lancent seront aussi supprimés` : "programme qui la lance sera aussi supprimé"}.`
                            : "La routine disparaîtra de l’accueil."}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmDelete(false)} disabled={saving}>Garder</Button>
                    <Button color="error" variant="contained" onClick={remove} disabled={saving}>Supprimer</Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
