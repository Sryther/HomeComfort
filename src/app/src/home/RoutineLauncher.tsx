import React from "react";
import { ButtonBase, CircularProgress, Stack, Typography } from "@mui/material";
import { CheckCircle, ErrorOutlined, PlayCircle } from "@mui/icons-material";

import { useSceneRunner } from "./routines";
import { RADIUS } from "../theme";

/** A big button that runs a routine, with feedback while it runs and once it is done. */
export default function RoutineLauncher({ scene, large = false }: { scene: any; /** The wall tablet: read and touched from further away. */ large?: boolean }) {
    const iconSize = large ? 48 : 36;
    const { state, run } = useSceneRunner(scene);
    const count = Array.isArray(scene.actions) ? scene.actions.length : 0;

    const icon = {
        idle: <PlayCircle sx={{ fontSize: iconSize, color: "primary.main" }} />,
        running: <CircularProgress size={iconSize - 4} />,
        done: <CheckCircle sx={{ fontSize: iconSize, color: "success.main" }} />,
        failed: <ErrorOutlined sx={{ fontSize: iconSize, color: "error.main" }} />,
    }[state];

    const caption = {
        idle: count === 0 ? "Aucune action" : `${count} action${count > 1 ? "s" : ""}`,
        running: "En cours…",
        done: "Terminé",
        failed: "Échec",
    }[state];

    return (
        <ButtonBase
            onClick={run}
            disabled={count === 0}
            aria-label={`Lancer la routine ${scene.name}`}
            sx={{
                justifyContent: "flex-start",
                textAlign: "left",
                borderRadius: RADIUS.lg,
                border: 1,
                borderColor: state === "done" ? "success.main" : state === "failed" ? "error.main" : "divider",
                bgcolor: "background.paper",
                p: large ? 2.5 : 1.75,
                minHeight: large ? 112 : 76,
                width: "100%",
                transition: "border-color .2s, background-color .2s",
                "&:hover": { bgcolor: "action.hover" },
                "&.Mui-disabled": { opacity: 0.5 },
            }}
        >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", minWidth: 0 }}>
                {icon}
                <Stack sx={{ minWidth: 0 }}>
                    <Typography variant={large ? "h6" : "subtitle1"} title={scene.name} sx={{
                        lineHeight: 1.25, overflowWrap: "break-word",
                        // Two lines at most: the whole name is in its title.
                        display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
                    }}>{scene.name}</Typography>
                    <Typography variant="body2" sx={{ color: "text.secondary" }} aria-live="polite">{caption}</Typography>
                </Stack>
            </Stack>
        </ButtonBase>
    );
}
