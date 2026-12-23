import React, { Component } from "react";
import {
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    Stack,
    Typography
} from "@mui/material";
import { DeleteSweep } from "@mui/icons-material";
import moment from "moment";
import { toast } from "react-toastify";

import EventApiClient from "../api-client/clients/EventApiClient";
import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import EventArguments from "../ui/events/EventArguments";
import { HomeDevice, useHomeData } from "../home/homeDevices";
import { describeAction, Scene } from "../automation/actions";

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

const VERB_COLORS: Record<string, "success" | "info" | "warning" | "error" | "default"> = {
    POST: "success",
    PUT: "info",
    PATCH: "info",
    DELETE: "error",
};

/** The history needs the devices and routines to name them. */
export default function HistoryPage() {
    const { devices, scenes } = useHomeData();
    return <History devices={devices} scenes={scenes} />;
}

class History extends Component<{ devices: HomeDevice[]; scenes: Scene[] }, State> {
    state: State = { events: [], loading: true, isClearOpen: false, clearing: false };

    async componentDidMount() {
        await this.load();
    }

    async load() {
        try {
            const events = await EventApiClient.getInstance().latest(300);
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

    renderEvent(e: any) {
        const verb = String(e.httpVerb || "").toUpperCase();
        const date = moment(e.date);
        const sentence = describeAction({ route: String(e.route ?? ""), httpVerb: verb, deviceId: e.deviceId ?? "", args: e.args }, this.props.devices, this.props.scenes);

        return (
            <Card key={e._id} sx={{ m: 0.5, flexBasis: "auto", minHeight: 0 }}>
                <CardContent sx={{ display: "block" }}>
                    <Stack spacing={1}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                            <Chip size="small" label={verb} color={VERB_COLORS[verb] ?? "default"} variant="outlined" />
                            <Typography variant="subtitle2">
                                {date.format("DD/MM/YYYY HH:mm:ss")}
                            </Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>{fromNow(e.date)}</Typography>
                        </Stack>
                        {sentence !== `${verb} ${e.route}` && (
                            <Typography variant="subtitle1" sx={{ overflowWrap: "anywhere" }}>{sentence}</Typography>
                        )}
                        <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all", opacity: 0.85, fontSize: 13 }}>
                            {e.route}
                        </Typography>
                        {sentence === `${verb} ${e.route}` && (e.deviceType || e.deviceId) && (
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                                Équipement : {[e.deviceType, e.deviceId].filter(Boolean).join(" · ")}
                            </Typography>
                        )}
                        <Divider />
                        <EventArguments args={e.args} />
                    </Stack>
                </CardContent>
            </Card>
        );
    }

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
                {loading && <Stack sx={{ alignItems: "center", py: 6 }}><CircularProgress /></Stack>}
                {!loading && events.length === 0 && (
                    <EmptyState title="Aucun événement" description="Les actions envoyées par l’application apparaîtront ici pendant un mois." />
                )}
                <Stack spacing={1}>
                    {events.map((e: any) => this.renderEvent(e))}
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
