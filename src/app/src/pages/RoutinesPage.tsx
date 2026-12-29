import React, { useState } from "react";
import { Alert, Box, Button, Card, CircularProgress, Divider, Skeleton, Stack, Typography } from "@mui/material";
import { Add, CheckCircle, Edit, ErrorOutlined, EventNote, History, PlayArrow } from "@mui/icons-material";

import Page from "../ui/page/Page";
import EmptyState from "../ui/state/EmptyState";
import ResourceEditorDialog from "../ui/resource-editor/ResourceEditorDialog";
import { HomeDevice, useHomeData } from "../home/homeDevices";
import { useTrash } from "../home/trash";
import { useSceneRunner } from "../home/routines";
import { describeAction, isAboutTrashedDevice, runSceneAction, Scene, sceneRoute } from "../automation/actions";
import ScheduleWizard, { Schedule } from "../automation/ScheduleWizard";
import RoutineBuilder from "../automation/RoutineBuilder";
import { useSchedules } from "../automation/schedules";
import { describeCron, formatNextRun } from "../automation/when";

function RoutineCard({ scene, devices, trashed, scenes, schedules, onSchedule, onEdit, onVersions }: {
    scene: Scene;
    devices: HomeDevice[];
    /** The devices in the trash: their actions are left out. */
    trashed: HomeDevice[];
    scenes: Scene[];
    schedules: Schedule[];
    onSchedule: () => void;
    onEdit: () => void;
    onVersions: () => void;
}) {
    const { state, run } = useSceneRunner(scene);
    const actions = [...(scene.actions ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const linked = schedules.filter((s) => s.action?.route === sceneRoute(scene._id));

    const runLabel = { idle: "Lancer", running: "En cours…", done: "Terminé", failed: "Échec, relancer" }[state];
    const runIcon = {
        idle: <PlayArrow />,
        running: <CircularProgress size={20} color="inherit" />,
        done: <CheckCircle />,
        failed: <ErrorOutlined />,
    }[state];

    return (
        <Card variant="outlined" sx={{ borderRadius: "16px", backgroundImage: "none", p: 2, display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Typography variant="h6" component="h2" sx={{ overflowWrap: "break-word" }}>{scene.name}</Typography>

            {actions.length === 0 ? (
                <Typography variant="body2" sx={{ color: "text.secondary", flexGrow: 1 }}>Cette routine ne contient encore aucune action.</Typography>
            ) : (
                <Box component="ol" sx={{ m: 0, pl: 3, flexGrow: 1, "& li": { py: 0.25 } }}>
                    {actions.map((action, index) => {
                        const inTrash = isAboutTrashedDevice(action, devices, trashed);
                        return (
                            <Typography component="li" variant="body1" key={action._id ?? index} sx={{ overflowWrap: "break-word", color: inTrash ? "text.secondary" : undefined }}>
                                {describeAction(action, inTrash ? trashed : devices, scenes)}
                                {inTrash && <Typography component="span" variant="body2" sx={{ color: "text.secondary" }}> · équipement à la corbeille, action ignorée</Typography>}
                            </Typography>
                        );
                    })}
                </Box>
            )}

            <Button
                variant="contained"
                size="large"
                color={state === "done" ? "success" : state === "failed" ? "error" : "primary"}
                startIcon={runIcon}
                onClick={run}
                disabled={actions.length === 0 || state === "running"}
                sx={{ minHeight: 52 }}
                aria-live="polite"
            >
                {runLabel}
            </Button>

            <Divider />

            <Box>
                <Typography variant="subtitle2">Programmes</Typography>
                {linked.length === 0 ? (
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>Lancée seulement à la demande.</Typography>
                ) : (
                    linked.map((schedule) => (
                        <Typography variant="body2" key={schedule._id} sx={{ color: schedule.enabled === false ? "text.secondary" : undefined }}>
                            {describeCron(schedule.cronExpression)}
                            {schedule.enabled === false ? " (en pause)" : schedule.nextRun ? ` · prochaine fois ${formatNextRun(schedule.nextRun)}` : ""}
                        </Typography>
                    ))
                )}
            </Box>

            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                <Button variant="outlined" startIcon={<EventNote />} onClick={onSchedule}>Programmer</Button>
                <Button startIcon={<Edit />} onClick={onEdit}>Modifier</Button>
                <Button startIcon={<History />} onClick={onVersions} color="secondary">Versions</Button>
            </Stack>
        </Card>
    );
}

export default function RoutinesPage() {
    const { devices, scenes, loading, failures } = useHomeData();
    const { devices: trashed } = useTrash();
    const { schedules } = useSchedules();
    const [scheduling, setScheduling] = useState<Scene | null>(null);
    const [editing, setEditing] = useState<Scene | null>(null);
    const [versions, setVersions] = useState<Scene | null>(null);
    const [creating, setCreating] = useState(false);
    const ordered = [...scenes].sort((a, b) => String(a.name).localeCompare(String(b.name), "fr"));

    return (
        <Page
            title="Routines"
            subtitle="Plusieurs actions lancées d’un seul geste, à la demande ou à heure fixe."
            right={<Button variant="contained" startIcon={<Add />} onClick={() => setCreating(true)} sx={{ minHeight: 40 }}>Nouvelle routine</Button>}
        >
            {failures > 0 && <Alert severity="warning" sx={{ mb: 2 }}>Certaines informations n’ont pas pu être chargées : des noms d’équipements peuvent manquer.</Alert>}

            {loading && <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" } }}>{[0, 1].map((i) => <Skeleton key={i} variant="rounded" height={260} />)}</Box>}

            {!loading && scenes.length === 0 && (
                <EmptyState title="Aucune routine" description="Les routines regroupent plusieurs actions, par exemple « Cinéma » : descendre l’écran, allumer le vidéoprojecteur et éteindre les lumières." actionLabel="Créer une routine" onAction={() => setCreating(true)} />
            )}

            {/* Cards of the same row as high as each other: their buttons in line. */}
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))", alignItems: "stretch" }}>
                {ordered.map((scene) => (
                    <RoutineCard
                        key={scene._id}
                        scene={scene}
                        devices={devices}
                        trashed={trashed}
                        scenes={scenes}
                        schedules={schedules}
                        onSchedule={() => setScheduling(scene)}
                        onEdit={() => setEditing(scene)}
                        onVersions={() => setVersions(scene)}
                    />
                ))}
            </Box>

            <ScheduleWizard
                open={scheduling !== null}
                onClose={() => setScheduling(null)}
                devices={devices}
                scenes={scenes}
                presetAction={scheduling ? runSceneAction(scheduling) : undefined}
            />

            <RoutineBuilder
                open={creating || editing !== null}
                onClose={() => { setCreating(false); setEditing(null); }}
                devices={devices}
                scenes={scenes}
                schedules={schedules}
                scene={editing}
            />

            {versions && (
                <ResourceEditorDialog
                    open
                    resource={{ path: "scene", id: versions._id, name: versions.name }}
                    title="Versions de la routine"
                    onClose={() => setVersions(null)}
                />
            )}
        </Page>
    );
}
