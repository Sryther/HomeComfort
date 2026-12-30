import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert, Box, Button, ButtonBase, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    List, ListItem, ListItemButton, ListItemText, Stack, TextField, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { AcUnit, ArrowBack, CheckCircle, CleaningServices, Computer, Fullscreen, Lightbulb, Restore, Search, Theaters, WarningAmber } from "@mui/icons-material";

import ApiClient from "../../api-client";
import { DeviceKind } from "../../home/homeDevices";
import SchemaForm from "../../ui/resource-editor/SchemaForm";
import { FieldErrors, FieldPath, JsonSchema, isVisible, newValueFor, propertiesOf, toPayload, validate } from "../../ui/resource-editor/schema";
import { notifyResourceUpdated } from "../../ui/resource-editor/resourceEvents";
import { errorMessage } from "../cards/api";
import XiaomiAccountDialog from "../cards/XiaomiAccountDialog";
import { restoreDevice } from "../../home/trashActions";
import { DEVICE_TYPES, DeviceModel, DeviceType, discover, Found } from "./deviceTypes";
import { RADIUS } from "../../theme";

const ICONS: Record<DeviceKind, React.ReactElement> = {
    air: <AcUnit />, light: <Lightbulb />, projector: <Theaters />, screen: <Fullscreen />, vacuum: <CleaningServices />, computer: <Computer />,
};

type Step = "type" | "model" | "find" | "form" | "result";

interface Result {
    id: string;
    /** null: nothing to test. */
    ok: boolean | null;
    message?: string;
}

const api = () => ApiClient.getInstance();

/**
 * The form of a model: its schema without the technical fields and the values
 * set by the model, nor the fields these values hide (e.g. the address of a
 * projector added on its serial port).
 */
function formSchema(schema: JsonSchema, model: DeviceModel): JsonSchema {
    const fixed: Record<string, unknown> = model.fixed ?? {};
    const hidden = new Set(["_id", ...Object.keys(fixed)]);
    const shownWith = (property: JsonSchema) => isVisible({ "x-visibleWhen": pick(property["x-visibleWhen"], fixed) }, schema, fixed);
    const properties = Object.fromEntries(propertiesOf(schema)
        .filter(([key, p]) => !hidden.has(key) && !p.readOnly && shownWith(p))
        .map(([key, p]) => [key, withoutConditionsOn(p, fixed)]));
    return { ...schema, properties, required: (schema.required ?? []).filter((key) => key in properties) };
}

/** The conditions of `when` on the fields set by the model. */
const pick = (when: Record<string, unknown> | undefined, fixed: Record<string, unknown>) =>
    when && Object.fromEntries(Object.entries(when).filter(([key]) => key in fixed));

/** The property without the conditions met by the model's values (those fields are not in the form). */
function withoutConditionsOn(property: JsonSchema, fixed: Record<string, unknown>): JsonSchema {
    const when = property["x-visibleWhen"];
    if (!when) return property;
    const rest = Object.fromEntries(Object.entries(when).filter(([key]) => !(key in fixed)));
    const { ["x-visibleWhen"]: _, ...copy } = property;
    return Object.keys(rest).length ? { ...copy, "x-visibleWhen": rest } : copy;
}

function TypeButton({ type, onClick }: { type: DeviceType; onClick: () => void }) {
    return (
        <ButtonBase onClick={onClick} sx={{
            justifyContent: "flex-start", textAlign: "left", borderRadius: RADIUS.lg, border: 1, borderColor: "divider",
            p: 1.75, minHeight: 72, width: "100%", gap: 1.5, "&:hover": { bgcolor: "action.hover" },
        }}>
            <Box sx={{ color: "primary.main", display: "flex", "& svg": { fontSize: 28 } }}>{ICONS[type.kind]}</Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" sx={{ lineHeight: 1.25 }}>{type.label}</Typography>
                <Typography variant="body2" sx={{ color: "text.secondary" }}>{type.description}</Typography>
            </Box>
        </ButtonBase>
    );
}

/**
 * Adds a device: its type, its model, then the search on the network (or the
 * serial ports) to fill the form, the form, and a first reading to check that
 * it answers. A device that does not answer is kept, and can be corrected.
 */
export default function AddDeviceDialog({ open, onClose, defaultRoom }: { open: boolean; onClose: () => void; defaultRoom?: string }) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));

    const [step, setStep] = useState<Step>("type");
    const [type, setType] = useState<DeviceType | null>(null);
    const [model, setModel] = useState<DeviceModel | null>(null);

    const [searching, setSearching] = useState(false);
    const [found, setFound] = useState<Found[] | null>(null);
    const [searchError, setSearchError] = useState<string | null>(null);
    const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
    const [xiaomiOpen, setXiaomiOpen] = useState(false);
    const [hueResult, setHueResult] = useState<{ ok: boolean; message: string } | null>(null);
    const [hueIp, setHueIp] = useState("");

    const [schema, setSchema] = useState<JsonSchema | null>(null);
    const [draft, setDraft] = useState<Record<string, any>>({});
    const [cloudDid, setCloudDid] = useState<string | undefined>(undefined);
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [showAllErrors, setShowAllErrors] = useState(false);
    const [formKey, setFormKey] = useState(0);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [result, setResult] = useState<Result | null>(null);

    useEffect(() => {
        if (!open) return;
        setStep("type"); setType(null); setModel(null); setFound(null); setSearchError(null); setSignedIn(undefined);
        setHueResult(null); setHueIp(""); setSchema(null); setDraft({}); setCloudDid(undefined); setResult(null); setSaveError(null);
    }, [open]);

    const search = useCallback(async (chosen: DeviceModel) => {
        if (!chosen.discovery || chosen.discovery === "hue") return;
        setSearching(true);
        setSearchError(null);
        try {
            const answer = await discover(chosen.discovery);
            setFound(answer.found);
            setSignedIn(answer.signedIn);
        } catch (error) {
            setFound([]);
            setSearchError(errorMessage(error, "La recherche a échoué."));
        } finally {
            setSearching(false);
        }
    }, []);

    const openForm = useCallback(async (chosen: DeviceModel, values: Record<string, unknown> = {}, did?: string) => {
        setStep("form");
        setSaveError(null);
        setShowAllErrors(false);
        setFieldErrors({});
        setCloudDid(did);
        try {
            const full: JsonSchema = (await api().get(`${chosen.path}/schema`)).data;
            const shown = formSchema(full, chosen);
            setSchema(shown);
            const initial = newValueFor(shown) ?? {};
            setDraft({ ...initial, name: chosen.defaultName, ...(defaultRoom ? { room: defaultRoom } : {}), ...values });
            setFormKey((k) => k + 1);
        } catch (error) {
            setSchema(null);
            setSaveError(errorMessage(error, "Impossible de charger le formulaire."));
        }
    }, [defaultRoom]);

    const chooseModel = (chosen: DeviceModel) => {
        setModel(chosen);
        setFound(null);
        if (chosen.discovery) {
            setStep("find");
            search(chosen);
        } else {
            openForm(chosen);
        }
    };

    const chooseType = (chosen: DeviceType) => {
        setType(chosen);
        if (chosen.models.length === 1) chooseModel(chosen.models[0]);
        else setStep("model");
    };

    const pairHue = async () => {
        setSearching(true);
        setHueResult(null);
        try {
            const ip = hueIp.trim();
            const { status, data } = await api().get(`/light/hue/bridge/discover${ip ? `?ip=${encodeURIComponent(ip)}` : ""}`);
            const bridges = Array.isArray(data) ? data : [];
            const lights = bridges.reduce((sum: number, b: any) => sum + (b.foundLights?.length ?? 0), 0);
            setHueResult({ ok: status < 300, message: `${bridges.length || 1} pont${bridges.length > 1 ? "s" : ""} Hue appairé${bridges.length > 1 ? "s" : ""}, ${lights} lumière${lights > 1 ? "s" : ""} ajoutée${lights > 1 ? "s" : ""} à la maison.` });
            notifyResourceUpdated({ path: "light/hue/bridge", id: "" });
        } catch (error) {
            setHueResult({ ok: false, message: errorMessage(error, "L’appairage du pont Hue a échoué.") });
        } finally {
            setSearching(false);
        }
    };

    const errors = useMemo(() => (schema ? { ...validate(schema, draft), ...fieldErrors } : {}), [schema, draft, fieldErrors]);
    const onFieldError = useCallback((path: FieldPath, message: string | null) => {
        setFieldErrors((current) => {
            if (message === null) { const { [path]: _, ...rest } = current; return rest; }
            return { ...current, [path]: message };
        });
    }, []);

    /** Creates the device (or saves the corrections), then reads it once. */
    const save = async () => {
        if (!schema || !model) return;
        if (Object.keys(errors).length > 0) { setShowAllErrors(true); return; }
        setSaving(true);
        setSaveError(null);
        const payload = Object.fromEntries(Object.entries({ ...toPayload(schema, draft), ...(model.fixed ?? {}) }).filter(([, v]) => v !== null));
        let id = result?.id;
        try {
            if (id) await api().put(`${model.path}/${id}`, payload);
            else id = (await api().post(model.path, payload)).data._id as string;
        } catch (error) {
            setSaving(false);
            setSaveError(errorMessage(error, "Le serveur a refusé ces réglages."));
            return;
        }
        notifyResourceUpdated({ path: model.path.replace(/^\//, ""), id: id! });
        let outcome: Result = { id: id!, ok: null, message: model.untested };
        try {
            // A robot of the Xiaomi account: its token is taken from it.
            if (cloudDid) await api().post(`${model.path}/${id}/cloud-token`, { did: cloudDid, updateAddress: true });
            if (model.test) {
                await model.test(id!);
                outcome = { id: id!, ok: true };
            }
        } catch (error) {
            outcome = { id: id!, ok: false, message: errorMessage(error, "Il ne répond pas.") };
        }
        setResult(outcome);
        setSaving(false);
        setStep("result");
    };

    const back = () => {
        if (step === "model") setStep("type");
        else if (step === "find") setStep(type && type.models.length > 1 ? "model" : "type");
        else if (step === "form") setStep(result ? "result" : model?.discovery ? "find" : type && type.models.length > 1 ? "model" : "type");
    };

    const title = {
        type: "Ajouter un équipement",
        model: `${type?.label ?? ""} : quel modèle ?`,
        find: model?.discovery === "hue" ? "Appairer le pont Hue" : `Trouver ${type?.label.toLowerCase() ?? "l’équipement"}`,
        form: result ? "Corriger les réglages" : model?.label ?? "",
        result: draft.name ?? "",
    }[step];

    const known = (found ?? []).filter((f) => f.known);
    const fresh = (found ?? []).filter((f) => !f.known);

    return (
        <>
            <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} scroll="paper">
                <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    {step !== "type" && step !== "result" && (
                        <Button onClick={back} startIcon={<ArrowBack />} size="small" sx={{ minWidth: 0, mr: 0.5 }} disabled={saving}>Retour</Button>
                    )}
                    <Box component="span" sx={{ minWidth: 0 }}>{title}</Box>
                </DialogTitle>
                <DialogContent dividers>
                    {step === "type" && (
                        <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" } }}>
                            {DEVICE_TYPES.map((t) => <TypeButton key={t.kind} type={t} onClick={() => chooseType(t)} />)}
                        </Box>
                    )}

                    {step === "model" && type && (
                        <List disablePadding>
                            {type.models.map((m) => (
                                <ListItemButton key={m.key} onClick={() => chooseModel(m)} sx={{ borderRadius: RADIUS.md, minHeight: 56 }}>
                                    <ListItemText primary={m.label} secondary={m.discovery === "serial" ? "Relié par câble au serveur" : m.path.includes("epson") ? "Piloté par le réseau" : undefined} />
                                </ListItemButton>
                            ))}
                        </List>
                    )}

                    {step === "find" && model?.discovery === "hue" && (
                        <Stack spacing={2}>
                            <Typography>
                                Appuyez sur le gros bouton rond du pont Hue, puis, dans les 30 secondes, sur « Appairer ». Helix trouve le pont sur le réseau et ajoute ses lumières.
                            </Typography>
                            {searching && (
                                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                                    <CircularProgress size={20} />
                                    <Typography>Recherche du pont et appairage…</Typography>
                                </Stack>
                            )}
                            {hueResult && <Alert severity={hueResult.ok ? "success" : "warning"}>{hueResult.message}</Alert>}
                            {hueResult && !hueResult.ok && (
                                <TextField
                                    label="Adresse IP du pont (si Helix ne le trouve pas)"
                                    placeholder="192.168.1.20"
                                    value={hueIp}
                                    onChange={(event) => setHueIp(event.target.value)}
                                    size="small"
                                    slotProps={{ htmlInput: { inputMode: "decimal", spellCheck: false } }}
                                />
                            )}
                        </Stack>
                    )}

                    {step === "find" && model && model.discovery !== "hue" && (
                        <Stack spacing={2}>
                            {model.hint && <Typography variant="body2" sx={{ color: "text.secondary" }}>{model.hint}</Typography>}
                            {searching && (
                                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", py: 2 }}>
                                    <CircularProgress size={20} />
                                    <Typography>{model.discovery === "serial" ? "Lecture des ports série du serveur…" : "Recherche sur le réseau (quelques secondes)…"}</Typography>
                                </Stack>
                            )}
                            {!searching && searchError && <Alert severity="warning">{searchError}</Alert>}
                            {!searching && model.discovery === "vacuum" && signedIn === false && (
                                <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => setXiaomiOpen(true)}>Connecter</Button>}>
                                    Connectez le compte Xiaomi pour voir vos robots et récupérer leur jeton.
                                </Alert>
                            )}
                            {!searching && found && fresh.length === 0 && (
                                <Typography sx={{ color: "text.secondary" }}>
                                    {known.length > 0 ? "Rien de nouveau : ce qui a été trouvé est déjà dans Helix." : model.discovery === "serial" ? "Aucun port série trouvé sur le serveur." : "Rien trouvé sur le réseau."} Vous pouvez saisir les réglages à la main.
                                </Typography>
                            )}
                            {!searching && fresh.length > 0 && (
                                <List disablePadding aria-label="Trouvés">
                                    {fresh.map((f) => f.trashed ? (
                                        // Deleted earlier: restoring it brings back its configuration (token, room, routines).
                                        <ListItem key={`${f.label}-${f.detail}`} sx={{ borderRadius: RADIUS.md, border: 1, borderColor: "divider", mb: 1, minHeight: 56, gap: 1, flexWrap: "wrap" }}>
                                            <ListItemText primary={f.label} secondary={`« ${f.trashed.name} » est dans la corbeille${f.detail ? ` · ${f.detail}` : ""}`} sx={{ minWidth: 180 }} />
                                            <Stack direction="row" spacing={1} sx={{ ml: "auto" }}>
                                                <Button size="small" onClick={() => openForm(model, f.values, f.cloudDid)}>Ajouter à nouveau</Button>
                                                <Button size="small" variant="contained" startIcon={<Restore />}
                                                        onClick={async () => { if (await restoreDevice(f.trashed!.path, f.trashed!.id, f.trashed!.name)) onClose(); }}>
                                                    Restaurer
                                                </Button>
                                            </Stack>
                                        </ListItem>
                                    ) : (
                                        <ListItemButton key={`${f.label}-${f.detail}`} onClick={() => openForm(model, f.values, f.cloudDid)} sx={{ borderRadius: RADIUS.md, border: 1, borderColor: "divider", mb: 1, minHeight: 56 }}>
                                            <ListItemText primary={f.label} secondary={f.detail} />
                                        </ListItemButton>
                                    ))}
                                </List>
                            )}
                            {!searching && known.length > 0 && (
                                <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, alignItems: "center" }}>
                                    <Typography variant="body2" sx={{ color: "text.secondary" }}>Déjà dans Helix :</Typography>
                                    {known.map((f) => <Chip key={`${f.label}-${f.detail}`} size="small" label={f.detail && model.discovery !== "serial" ? `${f.label} (${f.detail})` : f.label} />)}
                                </Stack>
                            )}
                        </Stack>
                    )}

                    {step === "form" && (
                        <Stack spacing={2}>
                            {model?.hint && !model.discovery && <Alert severity="info">{model.hint}</Alert>}
                            {cloudDid && <Alert severity="info">Le jeton du robot sera récupéré depuis le compte Xiaomi.</Alert>}
                            {saveError && <Alert severity="error">{saveError}</Alert>}
                            {!schema && !saveError && <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress /></Box>}
                            {schema && (
                                <SchemaForm key={formKey} schema={schema} value={draft} onChange={setDraft} errors={errors} showAllErrors={showAllErrors} onFieldError={onFieldError} />
                            )}
                        </Stack>
                    )}

                    {step === "result" && result && (
                        <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
                            {result.ok === true && (
                                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                                    <CheckCircle color="success" sx={{ fontSize: 40 }} />
                                    <Typography variant="h6" component="p">Ajouté, et il répond.</Typography>
                                </Stack>
                            )}
                            {result.ok === null && (
                                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                                    <CheckCircle color="success" sx={{ fontSize: 40 }} />
                                    <Typography variant="h6" component="p">Ajouté.</Typography>
                                </Stack>
                            )}
                            {result.ok === false && (
                                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                                    <WarningAmber color="warning" sx={{ fontSize: 40 }} />
                                    <Typography variant="h6" component="p">Ajouté, mais il ne répond pas encore.</Typography>
                                </Stack>
                            )}
                            {result.message && <Alert severity={result.ok === false ? "warning" : "info"} sx={{ alignSelf: "stretch" }}>{result.message}</Alert>}
                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                Il apparaît sur l’accueil{draft.room ? ` dans « ${draft.room} »` : ""}. Ses réglages restent modifiables depuis sa carte.
                            </Typography>
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
                    {step === "find" && model?.discovery === "hue" && (
                        <>
                            <Button onClick={onClose} color="secondary">{hueResult?.ok ? "Terminer" : "Annuler"}</Button>
                            {!hueResult?.ok && (
                                <Button variant="contained" onClick={pairHue} disabled={searching} startIcon={searching ? <CircularProgress size={16} color="inherit" /> : undefined}>
                                    Appairer
                                </Button>
                            )}
                        </>
                    )}
                    {step === "find" && model && model.discovery !== "hue" && (
                        <>
                            <Button startIcon={<Search />} onClick={() => search(model)} disabled={searching}>Chercher encore</Button>
                            <Button variant="outlined" onClick={() => openForm(model)} disabled={searching}>Saisir à la main</Button>
                        </>
                    )}
                    {step === "form" && (
                        <>
                            <Button onClick={onClose} color="secondary" disabled={saving}>Annuler</Button>
                            <Button variant="contained" onClick={save} disabled={!schema || saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}>
                                {saving ? (model?.test ? "Ajout et vérification…" : "Ajout…") : result ? "Enregistrer et vérifier" : "Ajouter"}
                            </Button>
                        </>
                    )}
                    {step === "result" && (
                        <>
                            {result?.ok === false && <Button onClick={() => setStep("form")}>Corriger les réglages</Button>}
                            {result?.ok === false && model?.test && <Button onClick={save} disabled={saving}>Vérifier à nouveau</Button>}
                            <Button variant="contained" onClick={onClose}>Terminer</Button>
                        </>
                    )}
                    {(step === "type" || step === "model") && <Button onClick={onClose} color="secondary">Annuler</Button>}
                </DialogActions>
            </Dialog>

            <XiaomiAccountDialog
                open={xiaomiOpen}
                onClose={() => setXiaomiOpen(false)}
                purpose="login"
                robot={{ id: "", name: "le robot" }}
                onDone={() => { setXiaomiOpen(false); if (model) search(model); }}
            />
        </>
    );
}
