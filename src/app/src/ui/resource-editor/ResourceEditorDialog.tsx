import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Paper,
    Stack,
    Tab,
    Tabs,
    Typography,
    useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { History, Restore, EditNote } from "@mui/icons-material";
import { toast } from "react-toastify";

import ResourceApiClient, { ConfigurationVersion } from "../../api-client/clients/ResourceApiClient";
import SchemaForm from "./SchemaForm";
import { notifyResourceUpdated } from "./resourceEvents";
import {
    FieldErrors,
    FieldPath,
    JsonSchema,
    changesBetween,
    configurationOf,
    propertiesOf,
    toPayload,
    validate,
} from "./schema";

/** A resource the editor can open. */
export interface EditableResource {
    /** Collection path of the resource under `/api`, e.g. `network/endpoints`. */
    path: string;
    id: string;
    /** Shown in the title of the dialog. */
    name?: string;
}

export interface ResourceEditorDialogProps {
    open: boolean;
    resource: EditableResource;
    /** Title of the dialog, e.g. "Modifier l'équipement". */
    title?: string;
    onClose: () => void;
    /** Called after the configuration was saved or restored. */
    onSaved?: () => void;
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const relativeFormat = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

function formatDate(iso: string): string {
    return dateFormat.format(new Date(iso));
}

function formatRelative(iso: string): string {
    const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
    const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
    }
    return "à l’instant";
}

/** Message of a failed request: the text sent by the server, when there is one. */
function errorMessage(error: any): string {
    const data = error?.response?.data;
    if (data && typeof data === "object" && typeof data.message === "string") return data.message;
    if (typeof data === "string" && data.trim() !== "" && !data.trimStart().startsWith("<")) return data;
    if (!error?.response) return "Le serveur Helix ne répond pas.";
    if (error?.response?.status === 404) return "Ressource introuvable.";
    return error?.message ?? "Erreur inconnue.";
}

type Confirmation = { kind: "restore"; version: ConfigurationVersion } | { kind: "discard" } | null;

/**
 * Edits a resource with a form generated from its schema (required and optional
 * fields, types, formats) and lets the user restore one of its previous
 * configurations.
 */
export default function ResourceEditorDialog({ open, resource, title, onClose, onSaved }: ResourceEditorDialogProps) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
    const client = ResourceApiClient.getInstance();

    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [schema, setSchema] = useState<JsonSchema | null>(null);
    const [current, setCurrent] = useState<Record<string, any>>({});
    const [draft, setDraft] = useState<Record<string, any>>({});
    const [versions, setVersions] = useState<ConfigurationVersion[]>([]);
    const [historyError, setHistoryError] = useState<string | null>(null);

    const [tab, setTab] = useState<"form" | "history">("form");
    const [formKey, setFormKey] = useState(0);
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [showAllErrors, setShowAllErrors] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [confirmation, setConfirmation] = useState<Confirmation>(null);

    const resetForm = (configuration: Record<string, any>) => {
        setDraft(configuration);
        setFieldErrors({});
        setShowAllErrors(false);
        setSaveError(null);
        setFormKey((key) => key + 1);
    };

    const loadHistory = useCallback(async () => {
        try {
            const { data } = await client.history(resource.path, resource.id);
            setVersions(data);
            setHistoryError(null);
        } catch (error: any) {
            setVersions([]);
            setHistoryError(errorMessage(error));
        }
    }, [client, resource.path, resource.id]);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;

        setLoading(true);
        setLoadError(null);
        setNotice(null);
        setTab("form");

        Promise.all([client.getSchema(resource.path), client.get(resource.path, resource.id)])
            .then(([schemaResponse, itemResponse]) => {
                if (cancelled) return;
                const configuration = configurationOf(itemResponse.data);
                setSchema(schemaResponse.data);
                setCurrent(configuration);
                resetForm(configuration);
            })
            .catch((error) => !cancelled && setLoadError(errorMessage(error)))
            .finally(() => !cancelled && setLoading(false));
        loadHistory();

        return () => { cancelled = true; };
    }, [open, client, resource.path, resource.id, loadHistory]);

    const onFieldError = useCallback((path: FieldPath, message: string | null) => {
        setFieldErrors((errors) => {
            if (message === null) {
                if (!(path in errors)) return errors;
                const { [path]: _removed, ...rest } = errors;
                return rest;
            }
            return errors[path] === message ? errors : { ...errors, [path]: message };
        });
    }, []);

    const errors = useMemo<FieldErrors>(
        () => (schema ? { ...validate(schema, draft), ...fieldErrors } : {}),
        [schema, draft, fieldErrors],
    );
    const errorCount = Object.keys(errors).length;
    const dirty = useMemo(
        () => !!schema && JSON.stringify(toPayload(schema, draft)) !== JSON.stringify(toPayload(schema, current)),
        [schema, draft, current],
    );

    const afterChange = async (data: any) => {
        const configuration = configurationOf(data);
        setCurrent(configuration);
        resetForm(configuration);
        await loadHistory();
        notifyResourceUpdated({ path: resource.path, id: resource.id });
        onSaved?.();
    };

    const save = async () => {
        if (!schema) return;
        if (errorCount > 0) {
            setShowAllErrors(true);
            return;
        }
        setSaving(true);
        setSaveError(null);
        try {
            const { data } = await client.update(resource.path, resource.id, toPayload(schema, draft));
            await afterChange(data);
            toast.success("Configuration enregistrée");
            onClose();
        } catch (error: any) {
            setSaveError(errorMessage(error));
        } finally {
            setSaving(false);
        }
    };

    const restore = async (version: ConfigurationVersion) => {
        setConfirmation(null);
        setSaving(true);
        setSaveError(null);
        try {
            const { data } = await client.restore(resource.path, resource.id, version._id);
            await afterChange(data);
            setTab("form");
            setNotice(`Configuration du ${formatDate(version.createdAt)} restaurée. La configuration remplacée a été ajoutée à l’historique.`);
            toast.success("Configuration restaurée");
        } catch (error: any) {
            setSaveError(errorMessage(error));
        } finally {
            setSaving(false);
        }
    };

    /** Puts a previous configuration in the form, to review or adjust it before saving. */
    const loadInForm = (version: ConfigurationVersion) => {
        if (!schema) return;
        const configuration: Record<string, any> = {};
        for (const [key, property] of propertiesOf(schema)) {
            const source = property.readOnly ? current : version.data;
            if (source?.[key] !== undefined) configuration[key] = structuredClone(source[key]);
        }
        resetForm(configuration);
        setTab("form");
        setNotice(`Configuration du ${formatDate(version.createdAt)} chargée dans le formulaire : vérifiez-la puis enregistrez.`);
    };

    const requestClose = () => {
        if (saving) return;
        if (dirty) setConfirmation({ kind: "discard" });
        else onClose();
    };

    const renderForm = () => (
        <>
            {notice && <Alert severity="info" sx={{ mb: 2 }} onClose={() => setNotice(null)}>{notice}</Alert>}
            {showAllErrors && errorCount > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    {errorCount === 1 ? "Un champ est à corriger." : `${errorCount} champs sont à corriger.`}
                </Alert>
            )}
            <SchemaForm
                key={formKey}
                schema={schema!}
                value={draft}
                onChange={setDraft}
                errors={errors}
                showAllErrors={showAllErrors}
                onFieldError={onFieldError}
            />
        </>
    );

    const renderHistory = () => (
        <Stack spacing={2}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Les 3 dernières configurations remplacées sont conservées. Restaurer une version enregistre
                d’abord la configuration actuelle dans l’historique : l’opération peut donc être annulée.
            </Typography>
            {historyError && <Alert severity="error">Historique indisponible : {historyError}</Alert>}
            {!historyError && versions.length === 0 && (
                <Alert severity="info">Aucune version antérieure : l’historique se remplit à chaque modification.</Alert>
            )}
            {versions.map((version, index) => {
                const changes = schema ? changesBetween(schema, current, version.data) : [];
                return (
                    <Paper key={version._id} variant="outlined" sx={{ backgroundImage: "none" }}>
                        <Box sx={{ px: 2, pt: 2, pb: 1 }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mb: 1 }}>
                                <Typography variant="subtitle1">{formatDate(version.createdAt)}</Typography>
                                <Chip size="small" label={index === 0 ? "Version précédente" : `${index + 1} versions avant`} />
                                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                    remplacée {formatRelative(version.createdAt)}
                                </Typography>
                            </Stack>
                            {changes.length === 0 ? (
                                <Typography variant="body2" sx={{ color: "text.secondary" }}>Identique à la configuration actuelle.</Typography>
                            ) : (
                                <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", fontSize: 14, "& td": { py: 0.5, pr: 2, verticalAlign: "top", wordBreak: "break-word" } }}>
                                    <thead>
                                        <tr>
                                            <Typography component="td" variant="caption" sx={{ color: "text.secondary" }}>Champ</Typography>
                                            <Typography component="td" variant="caption" sx={{ color: "text.secondary" }}>Actuel</Typography>
                                            <Typography component="td" variant="caption" sx={{ color: "text.secondary" }}>Cette version</Typography>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {changes.map((change) => (
                                            <tr key={change.label}>
                                                <td>{change.label}</td>
                                                <Box component="td" sx={{ color: "text.secondary" }}>{change.before}</Box>
                                                <Box component="td" sx={{ color: "primary.main" }}>{change.after}</Box>
                                            </tr>
                                        ))}
                                    </tbody>
                                </Box>
                            )}
                        </Box>
                        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end", flexWrap: "wrap", px: 2, pb: 1.5 }}>
                            <Button size="small" startIcon={<EditNote />} disabled={saving} onClick={() => loadInForm(version)}>
                                Charger dans le formulaire
                            </Button>
                            <Button size="small" variant="contained" startIcon={<Restore />} disabled={saving || changes.length === 0}
                                    onClick={() => setConfirmation({ kind: "restore", version })}>
                                Restaurer
                            </Button>
                        </Stack>
                    </Paper>
                );
            })}
        </Stack>
    );

    return (
        <>
            <Dialog open={open} onClose={requestClose} fullWidth maxWidth="sm" fullScreen={fullScreen} scroll="paper">
                <DialogTitle sx={{ pb: 0 }}>
                    {title ?? "Modifier"}
                    {resource.name && <Typography variant="body2" sx={{ color: "text.secondary" }}>{resource.name}</Typography>}
                </DialogTitle>
                <Tabs value={tab} onChange={(_, value) => setTab(value)} sx={{ px: 3, borderBottom: 1, borderColor: "divider" }}>
                    <Tab value="form" label="Configuration" />
                    <Tab value="history" icon={<History fontSize="small" />} iconPosition="start" label={`Historique (${versions.length})`} />
                </Tabs>
                <DialogContent sx={{ pt: 2.5 }}>
                    {loading && <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}><CircularProgress /></Box>}
                    {!loading && loadError && <Alert severity="error">Impossible de charger la configuration : {loadError}</Alert>}
                    {!loading && !loadError && schema && (
                        <>
                            {saveError && <Alert severity="error" sx={{ mb: 2 }}>Le serveur a refusé la configuration : {saveError}</Alert>}
                            <Box sx={{ pt: 1 }}>{tab === "form" ? renderForm() : renderHistory()}</Box>
                        </>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button color="secondary" onClick={requestClose} disabled={saving}>Annuler</Button>
                    <Button
                        variant="contained"
                        onClick={save}
                        disabled={loading || !!loadError || !schema || saving || !dirty}
                        startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                    >
                        Enregistrer
                    </Button>
                </DialogActions>
            </Dialog>

            <Dialog open={confirmation !== null} onClose={() => setConfirmation(null)} maxWidth="xs">
                {confirmation?.kind === "restore" && (
                    <>
                        <DialogTitle>Restaurer cette configuration ?</DialogTitle>
                        <DialogContent>
                            <DialogContentText>
                                La configuration du {formatDate(confirmation.version.createdAt)} remplacera la configuration actuelle,
                                qui sera conservée dans l’historique.
                                {dirty && " Les modifications non enregistrées du formulaire seront perdues."}
                            </DialogContentText>
                        </DialogContent>
                        <DialogActions>
                            <Button color="secondary" onClick={() => setConfirmation(null)}>Annuler</Button>
                            <Button variant="contained" onClick={() => restore(confirmation.version)}>Restaurer</Button>
                        </DialogActions>
                    </>
                )}
                {confirmation?.kind === "discard" && (
                    <>
                        <DialogTitle>Abandonner les modifications ?</DialogTitle>
                        <DialogContent>
                            <DialogContentText>Les modifications non enregistrées seront perdues.</DialogContentText>
                        </DialogContent>
                        <DialogActions>
                            <Button color="secondary" onClick={() => setConfirmation(null)}>Continuer l’édition</Button>
                            <Button variant="contained" color="error" onClick={() => { setConfirmation(null); onClose(); }}>Abandonner</Button>
                        </DialogActions>
                    </>
                )}
            </Dialog>
        </>
    );
}
