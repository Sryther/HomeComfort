import React, { Component, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
    Box,
    Button,
    Card,
    Chip,
    CircularProgress,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    MenuItem,
    Stack,
    TextField,
    Typography
} from "@mui/material";
import { DeleteSweep, ExpandLess, ExpandMore, FilterAltOff } from "@mui/icons-material";
import moment from "moment";
import { toast } from "react-toastify";

import EventApiClient, { EventFilters } from "../api-client/clients/EventApiClient";
import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import EventArguments from "../ui/events/EventArguments";
import { HomeDevice, useHomeData } from "../home/homeDevices";
import { useTrash } from "../home/trash";
import { describeAction, Scene } from "../automation/actions";
import { formatTime } from "../automation/when";

interface State {
    events: any[];
    loading: boolean;
    isClearOpen: boolean;
    clearing: boolean;
}

const relativeFormat = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

/** "il y a 5 minutes", "hier"… */
function fromNow(date: number): string {
    const seconds = Math.round((date - Date.now()) / 1000);
    const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) return relativeFormat.format(Math.round(seconds / size), unit);
    }
    return "à l’instant";
}

/** Events by day, most recent first. */
function groupByDay(events: any[]): Array<[string, any[]]> {
    const days = new Map<string, any[]>();
    for (const event of events) {
        const key = moment(event.date).format("YYYY-MM-DD");
        if (!days.has(key)) days.set(key, []);
        days.get(key)!.push(event);
    }
    return [...days.entries()];
}

const VERB_COLORS: Record<string, "success" | "info" | "warning" | "error" | "default"> = {
    POST: "success",
    PUT: "info",
    PATCH: "info",
    DELETE: "error",
};

/** "Aujourd’hui", "Hier", or the day ("lundi 21 décembre"). */
function dayTitle(date: moment.Moment): string {
    const today = moment().startOf("day");
    const day = date.clone().startOf("day");
    const diff = today.diff(day, "days");
    const name = date.toDate().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(date.year() !== today.year() ? { year: "numeric" } : {}) });
    if (diff === 0) return `Aujourd’hui · ${name}`;
    if (diff === 1) return `Hier · ${name}`;
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** One event: when, what, and on demand the details (settings sent, technical route). */
function EventRow({ event, devices, scenes, today }: { event: any; devices: HomeDevice[]; scenes: Scene[]; today: boolean }) {
    const [open, setOpen] = useState(false);
    const verb = String(event.httpVerb || "").toUpperCase();
    const route = String(event.route ?? "");
    const sentence = describeAction({ route, httpVerb: verb, deviceId: event.deviceId ?? "", args: event.args }, devices, scenes);
    const known = sentence !== `${verb} ${route}`;

    return (
        <Box sx={{ display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", columnGap: 1.5, px: 2, py: 1.5 }}>
            <Box>
                <Typography variant="subtitle2" sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{formatTime(moment(event.date).hour(), moment(event.date).minute())}</Typography>
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body1" sx={{ fontWeight: 500, overflowWrap: "break-word" }}>
                    {known ? sentence : "Action technique"}
                </Typography>
                <Stack direction="row" sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1 }}>
                    {today && <Typography variant="caption" sx={{ color: "text.secondary" }}>{fromNow(event.date)}</Typography>}
                    <Button size="small" onClick={() => setOpen(!open)} endIcon={open ? <ExpandLess /> : <ExpandMore />}
                        sx={{ px: 0.5, minWidth: 0, ml: today ? 0 : -0.5, color: "text.secondary" }} aria-expanded={open}>
                        Détails
                    </Button>
                </Stack>
                <Collapse in={open || !known} unmountOnExit>
                    <Stack spacing={1} sx={{ mt: 0.5, p: 1.5, borderRadius: 2, bgcolor: "rgba(255,255,255,0.03)", border: 1, borderColor: "divider" }}>
                        <EventArguments args={event.args} />
                        <Divider />
                        <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
                            <Chip size="small" label={verb} color={VERB_COLORS[verb] ?? "default"} variant="outlined" sx={{ flexShrink: 0 }} />
                            <Typography variant="caption" sx={{ fontFamily: "monospace", wordBreak: "break-all", color: "text.secondary", pt: 0.25 }}>{route}</Typography>
                        </Stack>
                    </Stack>
                </Collapse>
            </Box>
        </Box>
    );
}

const FILTER_NAMES = ["room", "device", "category"] as const;

/** Room, device and kind of action: kept in the address, so that a filtered history can be shared. */
function HistoryFilters({ devices, filters, onChange }: { devices: HomeDevice[]; filters: EventFilters; onChange: (next: EventFilters) => void }) {
    const [categories, setCategories] = useState<Array<{ key: string; label: string }>>([]);
    useEffect(() => {
        EventApiClient.getInstance().categories().then(setCategories).catch(() => setCategories([]));
    }, []);

    const rooms = useMemo(() => [...new Set(devices.map((d) => d.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), [devices]);
    const inRoom = useMemo(
        () => devices.filter((d) => !filters.room || d.room === filters.room).sort((a, b) => a.name.localeCompare(b.name, "fr")),
        [devices, filters.room],
    );
    const active = FILTER_NAMES.some((name) => filters[name]);
    const field = { select: true, size: "small" as const, sx: { minWidth: 170, flex: "1 1 170px" } };

    return (
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5, alignItems: "center", mb: 3 }} role="search" aria-label="Filtrer l’historique">
            <TextField {...field} label="Pièce" value={filters.room ?? ""}
                onChange={(e) => {
                    const room = e.target.value || undefined;
                    // A device of another room no longer fits.
                    const device = devices.find((d) => d.id === filters.device);
                    onChange({ ...filters, room, device: room && device && device.room !== room ? undefined : filters.device });
                }}>
                <MenuItem value="">Toutes les pièces</MenuItem>
                {rooms.map((room) => <MenuItem key={room} value={room}>{room}</MenuItem>)}
            </TextField>
            <TextField {...field} label="Équipement" value={inRoom.some((d) => d.id === filters.device) ? filters.device : ""}
                onChange={(e) => onChange({ ...filters, device: e.target.value || undefined })}>
                <MenuItem value="">Tous les équipements</MenuItem>
                {inRoom.map((d) => <MenuItem key={d.id} value={d.id}>{d.name}{!filters.room && d.room ? ` · ${d.room}` : ""}</MenuItem>)}
            </TextField>
            <TextField {...field} label="Type d’action" value={categories.some((c) => c.key === filters.category) ? filters.category : ""}
                onChange={(e) => onChange({ ...filters, category: e.target.value || undefined })}>
                <MenuItem value="">Toutes les actions</MenuItem>
                {categories.map((c) => <MenuItem key={c.key} value={c.key}>{c.label}</MenuItem>)}
            </TextField>
            {active && (
                <Button startIcon={<FilterAltOff />} onClick={() => onChange({})} color="secondary" sx={{ minHeight: 40 }}>
                    Tout afficher
                </Button>
            )}
        </Stack>
    );
}

/** The history needs the devices and routines to name them. */
export default function HistoryPage() {
    const { devices, scenes } = useHomeData();
    // The devices in the trash keep their name in the history.
    const { devices: trashed } = useTrash();
    const named = useMemo(() => [...devices, ...trashed], [devices, trashed]);
    const [params, setParams] = useSearchParams();
    const filters: EventFilters = Object.fromEntries(FILTER_NAMES.map((name) => [name, params.get(name) ?? undefined]).filter(([, v]) => v));
    const setFilters = (next: EventFilters) => {
        const query = new URLSearchParams();
        for (const name of FILTER_NAMES) if (next[name]) query.set(name, next[name]!);
        setParams(query, { replace: true });
    };
    const key = FILTER_NAMES.map((name) => filters[name] ?? "").join("|");
    return (
        <History
            key={key}
            devices={named}
            scenes={scenes}
            filters={filters}
            filterBar={<HistoryFilters devices={devices} filters={filters} onChange={setFilters} />}
        />
    );
}

class History extends Component<{ devices: HomeDevice[]; scenes: Scene[]; filters: EventFilters; filterBar: React.ReactNode }, State> {
    state: State = { events: [], loading: true, isClearOpen: false, clearing: false };

    async componentDidMount() {
        await this.load();
    }

    async load() {
        try {
            const events = await EventApiClient.getInstance().latest(300, this.props.filters);
            this.setState({ events });
        } catch {
            // The client already shows a notification.
        } finally {
            this.setState({ loading: false });
        }
    }

    clear = async () => {
        this.setState({ clearing: true });
        try {
            const deleted = await EventApiClient.getInstance().clear();
            this.setState({ events: [], isClearOpen: false });
            toast.success(deleted > 1 ? `${deleted} événements supprimés` : "Historique vidé");
        } catch {
            // The client already shows a notification.
        } finally {
            this.setState({ clearing: false });
        }
    };

    render() {
        const { events, loading, isClearOpen, clearing } = this.state;

        return (
            <Page
                title="Historique"
                subtitle="Les actions envoyées par l’application au cours du dernier mois."
                right={
                    <Button
                        variant="outlined"
                        color="error"
                        startIcon={<DeleteSweep />}
                        disabled={loading || events.length === 0}
                        onClick={() => this.setState({ isClearOpen: true })}
                    >
                        Vider l’historique
                    </Button>
                }
            >
                {this.props.filterBar}
                {loading && <Stack sx={{ alignItems: "center", py: 6 }}><CircularProgress /></Stack>}
                {!loading && events.length === 0 && (Object.values(this.props.filters).some(Boolean)
                    ? <EmptyState title="Aucun événement" description="Aucune action du dernier mois ne correspond à ces filtres." />
                    : <EmptyState title="Aucun événement" description="Les actions envoyées par l’application apparaîtront ici pendant un mois." />
                )}
                <Stack spacing={3}>
                    {groupByDay(events).map(([day, dayEvents]) => (
                        <Box component="section" key={day} aria-label={dayTitle(moment(dayEvents[0].date))}>
                            <Typography variant="subtitle2" component="h2" sx={{ color: "text.secondary", mb: 1, textTransform: "none" }}>
                                {dayTitle(moment(dayEvents[0].date))}
                            </Typography>
                            <Card variant="outlined" sx={{ borderRadius: "16px", backgroundImage: "none" }}>
                                {dayEvents.map((event, i) => (
                                    <React.Fragment key={event._id}>
                                        {i > 0 && <Divider />}
                                        <EventRow event={event} devices={this.props.devices} scenes={this.props.scenes}
                                            today={moment(event.date).isSame(moment(), "day")} />
                                    </React.Fragment>
                                ))}
                            </Card>
                        </Box>
                    ))}
                </Stack>

                <Dialog open={isClearOpen} onClose={() => !clearing && this.setState({ isClearOpen: false })} maxWidth="xs">
                    <DialogTitle>Vider l’historique ?</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            Tous les événements seront définitivement supprimés. Cette action est irréversible.
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button color="secondary" disabled={clearing} onClick={() => this.setState({ isClearOpen: false })}>Annuler</Button>
                        <Button
                            variant="contained"
                            color="error"
                            disabled={clearing}
                            startIcon={clearing ? <CircularProgress size={16} color="inherit" /> : <DeleteSweep />}
                            onClick={this.clear}
                        >
                            Vider
                        </Button>
                    </DialogActions>
                </Dialog>
            </Page>
        );
    }
}
