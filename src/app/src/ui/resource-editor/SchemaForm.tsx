import React, { createContext, useContext, useEffect, useState } from "react";
import {
    Autocomplete,
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Button,
    FormControl,
    FormControlLabel,
    FormHelperText,
    IconButton,
    MenuItem,
    Stack,
    Switch,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import { Add, Delete, ExpandMore } from "@mui/icons-material";
import ApiClient from "../../api-client";

import {
    FieldErrors,
    FieldPath,
    JsonSchema,
    display,
    isEmpty,
    isFreeObject,
    isRequired,
    joinPath,
    labelOf,
    newValueFor,
    propertiesOf,
    isVisible,
    enumLabel,
} from "./schema";
import { RADIUS } from "../../theme";

interface FormContextValue {
    errors: FieldErrors;
    /** Show every error (after a save attempt), not only those of the fields already changed. */
    showAllErrors: boolean;
    touched: Set<FieldPath>;
    touch: (path: FieldPath) => void;
    /** Errors found by the fields themselves (e.g. a JSON text that does not parse). */
    setFieldError: (path: FieldPath, message: string | null) => void;
}

const FormContext = createContext<FormContextValue>({
    errors: {},
    showAllErrors: false,
    touched: new Set(),
    touch: () => undefined,
    setFieldError: () => undefined,
});

function useFieldError(path: FieldPath): string | undefined {
    const { errors, showAllErrors, touched } = useContext(FormContext);
    const visible = showAllErrors || [...touched].some((t) => t === path || path.startsWith(`${t}.`));
    return visible ? errors[path] : undefined;
}

/** Helper text of a field: its error, else its description, "Facultatif" and an example. */
function helperText(schema: JsonSchema, required: boolean, error?: string): React.ReactNode {
    if (error) return error;
    const parts = [schema.description, required ? null : "Facultatif", schema.example !== undefined ? `Ex. : ${schema.example}` : null];
    const text = parts.filter(Boolean).join(" · ");
    return text || undefined;
}

interface FieldProps {
    name: string;
    path: FieldPath;
    schema: JsonSchema;
    required: boolean;
    value: any;
    onChange: (value: any) => void;
}

function ReadOnlyField({ name, schema, value }: FieldProps) {
    return (
        <TextField
            label={labelOf(name, schema)}
            value={display(value)}
            disabled
            fullWidth
            size="small"
            multiline={typeof value === "object"}
        />
    );
}

function EnumField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch } = useContext(FormContext);
    const error = useFieldError(path);
    return (
        <TextField
            select
            label={labelOf(name, schema)}
            required={required}
            value={value ?? ""}
            onChange={(event) => { touch(path); onChange(event.target.value === "" ? undefined : event.target.value); }}
            error={!!error}
            helperText={helperText(schema, required, error)}
            fullWidth
            size="small"
        >
            {!required && <MenuItem value=""><em>Aucun</em></MenuItem>}
            {(schema.enum ?? []).map((option) => <MenuItem key={String(option)} value={option}>{enumLabel(schema, option)}</MenuItem>)}
        </TextField>
    );
}

function BooleanField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch } = useContext(FormContext);
    return (
        <FormControl>
            <FormControlLabel
                control={<Switch checked={value === true} onChange={(event) => { touch(path); onChange(event.target.checked); }} />}
                label={labelOf(name, schema)}
            />
            {helperText(schema, required) && <FormHelperText>{helperText(schema, required)}</FormHelperText>}
        </FormControl>
    );
}

function NumberField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch } = useContext(FormContext);
    const error = useFieldError(path);
    return (
        <TextField
            type="number"
            label={labelOf(name, schema)}
            required={required}
            value={value ?? ""}
            onChange={(event) => { touch(path); onChange(event.target.value === "" ? undefined : Number(event.target.value)); }}
            error={!!error}
            helperText={helperText(schema, required, error)}
            placeholder={schema.default !== undefined ? String(schema.default) : undefined}
            slotProps={{ htmlInput: { min: schema.minimum, max: schema.maximum, step: schema.type === "integer" ? 1 : "any" } }}
            fullWidth
            size="small"
        />
    );
}

/** The rooms already in use, suggested when choosing the room of a device. */
let roomsRequest: Promise<string[]> | null = null;
function useRooms(): string[] {
    const [rooms, setRooms] = useState<string[]>([]);
    useEffect(() => {
        roomsRequest ??= ApiClient.getInstance().get("/rooms")
            .then((response) => (Array.isArray(response.data) ? response.data.map(String) : []))
            .catch(() => { roomsRequest = null; return []; });
        let active = true;
        roomsRequest.then((list) => { if (active) setRooms(list); });
        return () => { active = false; };
    }, []);
    return rooms;
}

function RoomField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch } = useContext(FormContext);
    const error = useFieldError(path);
    const rooms = useRooms();
    return (
        <Autocomplete
            freeSolo
            options={rooms}
            value={value ?? ""}
            inputValue={value ?? ""}
            onInputChange={(_, text) => { touch(path); onChange(text); }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={labelOf(name, schema)}
                    required={required}
                    error={!!error}
                    helperText={helperText(schema, required, error)}
                    size="small"
                />
            )}
            fullWidth
        />
    );
}

function StringField(props: FieldProps) {
    if (props.schema.format === "room") return <RoomField {...props} />;
    return <TextStringField {...props} />;
}

function TextStringField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch } = useContext(FormContext);
    const error = useFieldError(path);
    const text = value ?? "";
    const secret = schema.format === "password";
    const long = !secret && typeof text === "string" && (text.length > 80 || text.includes("\n"));
    return (
        <TextField
            type={secret ? "password" : undefined}
            autoComplete={secret ? "new-password" : undefined}
            label={labelOf(name, schema)}
            required={required}
            value={text}
            onChange={(event) => { touch(path); onChange(event.target.value); }}
            error={!!error}
            helperText={helperText(schema, required, error)}
            multiline={long}
            maxRows={long ? 8 : undefined}
            slotProps={{ htmlInput: { spellCheck: schema.format ? false : undefined } }}
            sx={schema.format && !secret ? { "& input": { fontFamily: "monospace" } } : undefined}
            fullWidth
            size="small"
        />
    );
}

/** A free-form object (Mongoose `Mixed`), edited as JSON text. */
function JsonField({ name, path, schema, required, value, onChange }: FieldProps) {
    const { touch, setFieldError } = useContext(FormContext);
    const format = (v: any) => (isEmpty(v) ? "" : JSON.stringify(v, null, 2));
    const [text, setText] = useState(format(value));
    const [parseError, setParseError] = useState<string | null>(null);
    const fieldError = useFieldError(path);
    const error = parseError ?? fieldError;

    // Follow external changes (e.g. a version loaded from the history).
    useEffect(() => {
        if (!parseError) setText(format(value));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [JSON.stringify(value)]);

    useEffect(() => () => setFieldError(path, null), [path, setFieldError]);

    const handleChange = (next: string) => {
        touch(path);
        setText(next);
        if (next.trim() === "") {
            setParseError(null);
            setFieldError(path, null);
            onChange(undefined);
            return;
        }
        try {
            const parsed = JSON.parse(next);
            if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
            setParseError(null);
            setFieldError(path, null);
            onChange(parsed);
        } catch {
            const message = "JSON invalide : un objet est attendu, ex. { \"power\": true }";
            setParseError(message);
            setFieldError(path, message);
        }
    };

    return (
        <TextField
            label={labelOf(name, schema)}
            required={required}
            value={text}
            onChange={(event) => handleChange(event.target.value)}
            error={!!error}
            helperText={helperText(schema, required, error ?? undefined)}
            multiline
            minRows={2}
            maxRows={10}
            fullWidth
            size="small"
            sx={{ "& textarea": { fontFamily: "monospace", fontSize: 13 } }}
        />
    );
}

/** A list of simple values (e.g. identifiers). */
function PrimitiveArrayField({ name, path, schema, required, value, onChange }: FieldProps) {
    const items: any[] = Array.isArray(value) ? value : [];
    const itemSchema = schema.items ?? { type: "string" };
    return (
        <Box>
            <Typography variant="subtitle2">{labelOf(name, schema)}{required ? " *" : ""}</Typography>
            {helperText(schema, required) && <FormHelperText>{helperText(schema, required)}</FormHelperText>}
            <Stack spacing={1.5} sx={{ mt: 1.5 }}>
                {items.map((item, index) => (
                    <Stack key={index} direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                        <Field
                            name={`${index + 1}`}
                            path={joinPath(path, index)}
                            schema={{ ...itemSchema, title: `${labelOf(name, schema)} n°${index + 1}` }}
                            required
                            value={item}
                            onChange={(next) => onChange(items.map((current, i) => (i === index ? next : current)))}
                        />
                        <Tooltip title="Retirer">
                            <IconButton onClick={() => onChange(items.filter((_, i) => i !== index))}><Delete /></IconButton>
                        </Tooltip>
                    </Stack>
                ))}
            </Stack>
            <Button size="small" startIcon={<Add />} sx={{ mt: 1 }} onClick={() => onChange([...items, newValueFor(itemSchema)])}>
                Ajouter
            </Button>
        </Box>
    );
}

/** A list of objects (e.g. the actions of a scene), one collapsible panel per item. */
function ObjectArrayField({ name, path, schema, required, value, onChange }: FieldProps) {
    const items: any[] = Array.isArray(value) ? value : [];
    const itemSchema = schema.items!;
    const { errors, showAllErrors } = useContext(FormContext);
    const [expanded, setExpanded] = useState<number | false>(false);

    const summaryOf = (item: any, index: number): string => {
        const title = item?.description || item?.name || item?.route;
        return title ? `${index + 1}. ${title}` : `Élément ${index + 1}`;
    };

    return (
        <Box>
            <Typography variant="subtitle2">{labelOf(name, schema)}{required ? " *" : ""}</Typography>
            {helperText(schema, required) && <FormHelperText>{helperText(schema, required)}</FormHelperText>}
            <Box sx={{ mt: 1.5 }}>
                {items.length === 0 && <Typography variant="body2" sx={{ color: "text.secondary", mb: 1 }}>Aucun élément.</Typography>}
                {items.map((item, index) => {
                    const itemPath = joinPath(path, index);
                    const hasError = showAllErrors && Object.keys(errors).some((p) => p.startsWith(`${itemPath}.`));
                    return (
                        <Accordion
                            key={index}
                            expanded={expanded === index}
                            onChange={(_, isExpanded) => setExpanded(isExpanded ? index : false)}
                            disableGutters
                            variant="outlined"
                        >
                            <AccordionSummary expandIcon={<ExpandMore />}>
                                <Typography sx={{ color: hasError ? "error.main" : undefined, flexGrow: 1 }}>{summaryOf(item, index)}</Typography>
                            </AccordionSummary>
                            <AccordionDetails>
                                <ObjectFields
                                    path={itemPath}
                                    schema={itemSchema}
                                    value={item ?? {}}
                                    onChange={(next) => onChange(items.map((current, i) => (i === index ? next : current)))}
                                />
                                <Button
                                    color="error"
                                    size="small"
                                    startIcon={<Delete />}
                                    sx={{ mt: 2 }}
                                    onClick={() => { setExpanded(false); onChange(items.filter((_, i) => i !== index)); }}
                                >
                                    Retirer cet élément
                                </Button>
                            </AccordionDetails>
                        </Accordion>
                    );
                })}
            </Box>
            <Button
                size="small"
                startIcon={<Add />}
                sx={{ mt: 1 }}
                onClick={() => { onChange([...items, newValueFor(itemSchema)]); setExpanded(items.length); }}
            >
                Ajouter
            </Button>
        </Box>
    );
}

function NestedObjectField({ name, path, schema, required, value, onChange }: FieldProps) {
    return (
        <Box component="fieldset" sx={{ border: 1, borderColor: "divider", borderRadius: RADIUS.md, px: 2, pb: 2, pt: 1, m: 0 }}>
            <Typography component="legend" variant="subtitle2" sx={{ px: 0.5 }}>{labelOf(name, schema)}{required ? " *" : ""}</Typography>
            <ObjectFields path={path} schema={schema} value={value ?? {}} onChange={onChange} />
        </Box>
    );
}

function Field(props: FieldProps) {
    const { schema } = props;
    if (schema.readOnly) return <ReadOnlyField {...props} />;
    if (schema.enum) return <EnumField {...props} />;
    switch (schema.type) {
        case "boolean":
            return <BooleanField {...props} />;
        case "number":
        case "integer":
            return <NumberField {...props} />;
        case "array":
            return schema.items?.type === "object" && schema.items.properties
                ? <ObjectArrayField {...props} />
                : <PrimitiveArrayField {...props} />;
        case "object":
            return isFreeObject(schema) ? <JsonField {...props} /> : <NestedObjectField {...props} />;
        default:
            return <StringField {...props} />;
    }
}

interface ObjectFieldsProps {
    path: FieldPath;
    schema: JsonSchema;
    value: Record<string, any>;
    onChange: (value: Record<string, any>) => void;
}

/** The editable fields of an object, in schema order. */
function ObjectFields({ path, schema, value, onChange }: ObjectFieldsProps) {
    return (
        <Stack spacing={2.5}>
            {propertiesOf(schema)
                .filter(([, property]) => !property.readOnly && isVisible(property, schema, value))
                .map(([key, property]) => (
                    <Field
                        key={key}
                        name={key}
                        path={joinPath(path, key)}
                        schema={property}
                        required={isRequired(schema, key)}
                        value={value?.[key]}
                        onChange={(next) => {
                            const copy = { ...value };
                            if (next === undefined) delete copy[key];
                            else copy[key] = next;
                            onChange(copy);
                        }}
                    />
                ))}
        </Stack>
    );
}

export interface SchemaFormProps {
    schema: JsonSchema;
    value: Record<string, any>;
    onChange: (value: Record<string, any>) => void;
    errors: FieldErrors;
    showAllErrors: boolean;
    /** Errors found by the fields themselves (e.g. a JSON text that does not parse). */
    onFieldError: (path: FieldPath, message: string | null) => void;
}

/** Form generated from a JSON schema: one field per property, typed and validated. */
export default function SchemaForm({ schema, value, onChange, errors, showAllErrors, onFieldError }: SchemaFormProps) {
    const [touched, setTouched] = useState<Set<FieldPath>>(new Set());
    const touch = (path: FieldPath) => setTouched((current) => (current.has(path) ? current : new Set(current).add(path)));

    const readOnlyFields = propertiesOf(schema).filter(([key, property]) => property.readOnly && !isEmpty(value?.[key]));

    return (
        <FormContext.Provider value={{ errors, showAllErrors, touched, touch, setFieldError: onFieldError }}>
            <Typography variant="body2" sx={{ color: "text.secondary", mb: 2.5 }}>
                Les champs marqués d’un astérisque (*) sont obligatoires.
            </Typography>
            <ObjectFields path="" schema={schema} value={value} onChange={onChange} />
            {readOnlyFields.length > 0 && (
                <Box sx={{ mt: 3 }}>
                    <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Informations (lecture seule)</Typography>
                    <Stack spacing={2}>
                        {readOnlyFields.map(([key, property]) => (
                            <ReadOnlyField key={key} name={key} path={key} schema={property} required={false} value={value[key]} onChange={() => undefined} />
                        ))}
                    </Stack>
                </Box>
            )}
        </FormContext.Provider>
    );
}
