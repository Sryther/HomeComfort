import React, { useEffect, useState } from "react";
import { Alert, Button, CircularProgress } from "@mui/material";
import { CloudOff } from "@mui/icons-material";

import ApiClient from "../api-client";
import { isServerReachable, onServerStatus } from "../api-client/serverStatus";
import { notifyResourceUpdated } from "../ui/resource-editor/resourceEvents";

/** How often the server is asked again while it does not answer. */
const RETRY_MS = 10000;

/**
 * A single message when the server does not answer, instead of an error per
 * device; the server is asked again until it answers, then everything reloads.
 */
export default function ServerStatusBanner() {
    const [reachable, setReachable] = useState(isServerReachable());
    const [checking, setChecking] = useState(false);

    const check = async () => {
        setChecking(true);
        try {
            await ApiClient.getInstance().get("/rooms", { timeout: 8000 });
        } catch {
            // Status updated by the API client.
        } finally {
            setChecking(false);
        }
    };

    useEffect(() => onServerStatus((value) => {
        setReachable(value);
        // Back again: reload what could not be loaded.
        if (value) notifyResourceUpdated({ path: "*", id: "" });
    }), []);

    useEffect(() => {
        if (reachable) return;
        const timer = setInterval(() => { if (!document.hidden) check(); }, RETRY_MS);
        return () => clearInterval(timer);
    }, [reachable]);

    if (reachable) return null;

    return (
        <Alert
            severity="error"
            icon={<CloudOff />}
            role="alert"
            action={
                <Button color="inherit" onClick={check} disabled={checking} startIcon={checking ? <CircularProgress size={16} color="inherit" /> : undefined}>
                    Réessayer
                </Button>
            }
            sx={{ position: "sticky", top: 0, zIndex: (theme) => theme.zIndex.appBar + 1, borderRadius: 0, alignItems: "center" }}
        >
            <strong>Serveur injoignable.</strong> Vérifiez que le serveur Helix est allumé et que cet appareil est sur le réseau de la maison. Nouvel essai automatique toutes les 10 secondes.
        </Alert>
    );
}
