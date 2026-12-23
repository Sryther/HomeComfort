import React, { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    ListSubheader,
    MenuItem,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
    useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { toast } from "react-toastify";

import ApiClient from "../api-client";
import { HomeDevice } from "../home/homeDevices";
import { notifyResourceUpdated } from "../ui/resource-editor/resourceEvents";
import { Action, actionChoices, describeAction, matchChoice, Scene } from "./actions";
import { describeCron, describeDays, EVERY_DAY, isValidCron, parseCron, toCron, WEEK, WEEKDAYS, WEEKEND, When } from "./when";

export interface Schedule {
    _id?: string;
    cronExpression: string;
    action: Action;
    enabled?: boolean;
    nextRun?: string | null;
}

interface Props {
    open: boolean;
    onClose: () => void;
    devices: HomeDevice[];
    scenes: Scene[];
    /** The schedule to change; a new one is created when omitted. */
    schedule?: Schedule;
    /** The action of a new schedule (e.g. the routine being scheduled). */
    presetAction?: Action;
}

const HTTP_VERBS = ["POST", "PUT", "GET", "DELETE"];
const DEFAULT_WHEN: When = { hour: 7, minute: 0, days: [...WEEKDAYS] };

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Creates or changes a schedule in plain words: "When?" (a time and days of
 * the week), "What?" (a routine or a device action), then a summary sentence.
 * The CRON expression and the API call stay available in the advanced mode.
 */
export default function ScheduleWizard({ open, onClose, devices, scenes, schedule, presetAction }: Props) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down("sm"));
    const choices = useMemo(() => actionChoices(devices, scenes), [devices, scenes]);

    const [when, setWhen] = useState<When>(DEFAULT_WHEN);
    const [choiceKey, setChoiceKey] = useState("");
    const [value, setValue] = useState<number | undefined>(undefined);
    const [advanced, setAdvanced] = useState(false);
    const [cron, setCron] = useState(toCron(DEFAULT_WHEN));
    const [custom, setCustom] = useState({ route: "", httpVerb: "POST", args: "{}" });
    const [customAction, setCustomAction] = useState(false);
    const [saving, setSaving] = useState(false);

    // Fill the form each time it opens.
    useEffect(() => {
        if (!open) return;
        const action = schedule?.action ?? presetAction;
        const parsed = schedule ? parseCron(schedule.cronExpression) : DEFAULT_WHEN;
        const matched = action ? matchChoice(action, choices) : null;
        setWhen(parsed ?? DEFAULT_WHEN);
        setCron(schedule?.cronExpression ?? toCron(DEFAULT_WHEN));
        setChoiceKey(matched?.choice.key ?? "");
        setValue(matched?.value ?? matched?.choice.parameter?.initial);
        setCustomAction(!!action && !matched);
        setCustom({
            route: action?.route ?? "",
            httpVerb: (action?.httpVerb ?? "POST").toUpperCase(),
            args: JSON.stringify(action?.args ?? {}, null, 2),
        });
        setAdvanced(!parsed || (!!action && !matched));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const choice = choices.find((c) => c.key === choiceKey);

    const changeWhen = (next: When) => {
        setWhen(next);
        setCron(toCron(next));
    };
    const changeCron = (text: string) => {
        setCron(text);
        const parsed = parseCron(text);
        if (parsed) setWhen(parsed);
    };

    let argsError = "";
    let customArgs: Record<string, any> = {};
    if (customAction) {
        try {
            customArgs = custom.args.trim() === "" ? {} : JSON.parse(custom.args);
            if (typeof customArgs !== "object" || customArgs === null || Array.isArray(customArgs)) argsError = "Un objet JSON est attendu, par exemple { \"power\": true }.";
        } catch {
            argsError = "Ce n’est pas du JSON valide.";
        }
    }

    const action: Action | null = customAction
        ? (custom.route.trim() ? { deviceType: "manual", deviceId: (custom.route.match(/[0-9a-fA-F]{24}/g) ?? ["manual"]).pop()!, route: custom.route.trim(), httpVerb: custom.httpVerb, args: customArgs, description: "" } : null)
        : choice ? choice.build(value) : null;

    const cronValid = isValidCron(cron);
    const noDay = !advanced && when.days.length === 0;
    const valueInvalid = !customAction && !!choice?.parameter && (value === undefined || Number.isNaN(value) || value < choice.parameter.min || value > choice.parameter.max);
    const ready = !!action && cronValid && !noDay && !argsError && !valueInvalid;
    const summary = ready ? `${describeCron(cron)}, ${lowerFirst(describeAction(action!, devices, scenes))}.` : "";

    const save = async () => {
        if (!ready) return;
        setSaving(true);
        try {
            const body = { cronExpression: cron.trim(), action, enabled: schedule?.enabled ?? true };
            if (schedule?._id) await ApiClient.getInstance().put(`/schedule/${schedule._id}`, body);
            else await ApiClient.getInstance().post("/schedule", body);
            toast.success(schedule?._id ? "Programme modifié." : `Programme créé : ${summary}`);
            notifyResourceUpdated({ path: "schedule", id: schedule?._id ?? "" });
            onClose();
        } catch {
            toast.error("Le programme n’a pas pu être enregistré. Vérifiez l’heure et l’action, puis réessayez.");
        } finally {
            setSaving(false);
        }
    };

    const groups = [...new Set(choices.map((c) => c.group))];

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" fullScreen={phone} scroll="paper">
            <DialogTitle>{schedule?._id ? "Modifier le programme" : "Nouveau programme"}</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={3}>
                    <Box component="section">
                        <Typography variant="subtitle1" component="h3" sx={{ mb: 1.5 }}>1. Quand ?</Typography>
                        {advanced && !parseCron(cron) ? (
                            <Alert severity="info">Cette fréquence se règle avec l’expression CRON, dans le mode avancé ci-dessous.</Alert>
                        ) : (
                            <Stack spacing={2}>
                                <TextField
                                    type="time"
                                    label="Heure"
                                    value={`${pad(when.hour)}:${pad(when.minute)}`}
                                    onChange={(event) => {
                                        const [hour, minute] = event.target.value.split(":").map(Number);
                                        if (!Number.isNaN(hour) && !Number.isNaN(minute)) changeWhen({ ...when, hour, minute });
                                    }}
                                    sx={{ maxWidth: 200, "& input": { fontSize: 20 } }}
                                    slotProps={{ htmlInput: { step: 300 } }}
                                />
                                <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                                    {[["Tous les jours", EVERY_DAY], ["En semaine", WEEKDAYS], ["Le week-end", WEEKEND]].map(([label, days]) => {
                                        const selected = describeDays(when.days) === label;
                                        return (
                                            <Chip
                                                key={label as string}
                                                label={label as string}
                                                color={selected ? "primary" : "default"}
                                                variant={selected ? "filled" : "outlined"}
                                                onClick={() => changeWhen({ ...when, days: [...(days as number[])] })}
                                                sx={{ height: 40, fontSize: 15 }}
                                            />
                                        );
                                    })}
                                </Stack>
                                <ToggleButtonGroup
                                    color="primary"
                                    value={when.days}
                                    onChange={(_, days: number[]) => changeWhen({ ...when, days })}
                                    aria-label="Jours de la semaine"
                                    sx={{ flexWrap: "wrap", gap: 0.75, "& .MuiToggleButton-root": { width: 44, height: 44, borderRadius: "50% !important", border: 1, borderColor: "divider", fontWeight: 700 } }}
                                >
                                    {WEEK.map((d) => (
                                        <ToggleButton key={d.day} value={d.day} aria-label={d.long}>{d.short}</ToggleButton>
                                    ))}
                                </ToggleButtonGroup>
                                {noDay && <Typography variant="body2" color="error">Choisissez au moins un jour.</Typography>}
                            </Stack>
                        )}
                    </Box>

                    <Box component="section">
                        <Typography variant="subtitle1" component="h3" sx={{ mb: 1.5 }}>2. Quoi ?</Typography>
                        {customAction ? (
                            <Alert severity="info">Action personnalisée : elle se règle dans le mode avancé ci-dessous.</Alert>
                        ) : (
                            <Stack spacing={2}>
                                <TextField
                                    select
                                    label="Action"
                                    value={choiceKey}
                                    onChange={(event) => {
                                        const next = choices.find((c) => c.key === event.target.value);
                                        setChoiceKey(event.target.value);
                                        setValue(next?.parameter?.initial);
                                    }}
                                    fullWidth
                                    slotProps={{ select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 420 } } } } } }}
                                    helperText={choices.length === 0 ? "Aucune routine ni aucun équipement disponible." : undefined}
                                >
                                    {groups.flatMap((group) => [
                                        <ListSubheader key={`group-${group}`}>{group}</ListSubheader>,
                                        ...choices.filter((c) => c.group === group).map((c) => (
                                            <MenuItem key={c.key} value={c.key} sx={{ minHeight: 44, whiteSpace: "normal" }}>{c.label}</MenuItem>
                                        )),
                                    ])}
                                </TextField>
                                {choice?.parameter && (
                                    <TextField
                                        type="number"
                                        label={`${choice.parameter.label} (${choice.parameter.unit})`}
                                        value={value ?? ""}
                                        onChange={(event) => setValue(event.target.value === "" ? undefined : Number(event.target.value))}
                                        error={valueInvalid}
                                        helperText={`Entre ${choice.parameter.min} et ${choice.parameter.max} ${choice.parameter.unit}.`}
                                        slotProps={{ htmlInput: { min: choice.parameter.min, max: choice.parameter.max, step: choice.parameter.step } }}
                                        sx={{ maxWidth: 240 }}
                                    />
                                )}
                            </Stack>
                        )}
                    </Box>

                    <Alert severity={ready ? "success" : "info"} icon={false} sx={{ fontSize: 16 }}>
                        {ready ? summary : "Choisissez quand et quoi : le résumé du programme s’affichera ici."}
                    </Alert>

                    <Box>
                        <FormControlLabel
                            control={<Switch checked={advanced} onChange={(_, checked) => { setAdvanced(checked); if (!checked) { setCustomAction(false); const parsed = parseCron(cron); if (!parsed) changeWhen(DEFAULT_WHEN); } }} />}
                            label="Mode avancé (expression CRON, appel d’API)"
                        />
                        <Collapse in={advanced} unmountOnExit>
                            <Stack spacing={2} sx={{ mt: 1.5 }}>
                                <TextField
                                    label="Expression CRON"
                                    value={cron}
                                    onChange={(event) => changeCron(event.target.value)}
                                    error={!cronValid}
                                    helperText={cronValid ? describeCron(cron) : "Expression invalide. Format : minute heure jour-du-mois mois jour-de-la-semaine, par exemple 30 7 * * 1-5."}
                                    slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "monospace" } } }}
                                    fullWidth
                                />
                                <FormControlLabel
                                    control={<Switch checked={customAction} onChange={(_, checked) => setCustomAction(checked)} />}
                                    label="Action personnalisée (appel d’une route de l’API)"
                                />
                                {customAction && (
                                    <>
                                        <TextField label="Route" placeholder="/api/network/endpoints/<id>/wake" value={custom.route} onChange={(event) => setCustom({ ...custom, route: event.target.value })} fullWidth slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "monospace" } } }} />
                                        <TextField select label="Méthode HTTP" value={custom.httpVerb} onChange={(event) => setCustom({ ...custom, httpVerb: event.target.value })} sx={{ maxWidth: 200 }}>
                                            {HTTP_VERBS.map((verb) => <MenuItem key={verb} value={verb}>{verb}</MenuItem>)}
                                        </TextField>
                                        <TextField label="Arguments (JSON)" value={custom.args} onChange={(event) => setCustom({ ...custom, args: event.target.value })} error={!!argsError} helperText={argsError || "Corps de la requête (ou paramètres pour GET)."} multiline minRows={3} fullWidth slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "monospace" } } }} />
                                    </>
                                )}
                            </Stack>
                        </Collapse>
                    </Box>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Annuler</Button>
                <Button variant="contained" onClick={save} disabled={!ready || saving}>
                    {schedule?._id ? "Enregistrer" : "Créer le programme"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase("fr") + text.slice(1);
