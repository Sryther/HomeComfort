import React, { useEffect, useRef, useState } from "react";
import { ButtonBase, CircularProgress, Stack, Typography } from "@mui/material";
import { CheckCircle, ErrorOutlined, PlayCircle } from "@mui/icons-material";
import { toast } from "react-toastify";

import { runScene } from "./routines";

type RunState = "idle" | "running" | "done" | "failed";

/** A big button that runs a routine, with feedback while it runs and once it is done. */
export default function RoutineLauncher({ scene }: { scene: any }) {
    const [state, setState] = useState<RunState>("idle");
    const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(resetTimer.current), []);

    const count = Array.isArray(scene.actions) ? scene.actions.length : 0;

    const run = async () => {
        if (state === "running") return;
        setState("running");
        clearTimeout(resetTimer.current);
        const result = await runScene(scene);
        setState(result.ok ? "done" : "failed");
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
        resetTimer.current = setTimeout(() => setState("idle"), 4000);
    };

    const icon = {
        idle: <PlayCircle sx={{ fontSize: 36, color: "primary.main" }} />,
        running: <CircularProgress size={32} />,
        done: <CheckCircle sx={{ fontSize: 36, color: "success.main" }} />,
        failed: <ErrorOutlined sx={{ fontSize: 36, color: "error.main" }} />,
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
                borderRadius: "14px",
                border: 1,
                borderColor: state === "done" ? "success.main" : state === "failed" ? "error.main" : "divider",
                bgcolor: "background.paper",
                p: 1.75,
                minHeight: 76,
                width: "100%",
                transition: "border-color .2s, background-color .2s",
                "&:hover": { bgcolor: "action.hover" },
                "&.Mui-disabled": { opacity: 0.5 },
            }}
        >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", minWidth: 0 }}>
                {icon}
                <Stack sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle1" sx={{ lineHeight: 1.25, overflowWrap: "anywhere" }}>{scene.name}</Typography>
                    <Typography variant="body2" sx={{ color: "text.secondary" }} aria-live="polite">{caption}</Typography>
                </Stack>
            </Stack>
        </ButtonBase>
    );
}
