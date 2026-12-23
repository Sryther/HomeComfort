import React, { useCallback, useEffect, useState } from "react";
import { Alert, Button, CircularProgress, Stack, Typography } from "@mui/material";
import { Login, Logout } from "@mui/icons-material";
import { toast } from "react-toastify";

import { XiaomiSessionInfo, xiaomiApi } from "./api";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/**
 * The connection of Helix to the Xiaomi account: whether it is open, kept
 * between restarts and renewed by itself, with a way to open or close it.
 */
export default function XiaomiAccountStatus({ onSignIn, refreshKey }: { onSignIn: () => void; refreshKey?: unknown }) {
    const [session, setSession] = useState<XiaomiSessionInfo | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        xiaomiApi.session().then(setSession).catch(() => setSession(null));
    }, []);
    useEffect(load, [load, refreshKey]);

    const signOut = async () => {
        setBusy(true);
        try {
            await xiaomiApi.logout();
            toast.info("Déconnecté du compte Xiaomi");
            load();
        } catch {
            // The client already shows a notification.
        } finally {
            setBusy(false);
        }
    };

    if (!session) return <CircularProgress size={22} />;

    return (
        <Stack spacing={1.5} sx={{ alignItems: "flex-start" }}>
            <Typography variant="body2">
                {session.connected
                    ? `Connecté${session.since ? ` depuis le ${dateFormat.format(new Date(session.since))}` : ""}${session.renewable ? ", renouvelé automatiquement" : ""}.`
                    : "Non connecté."}
            </Typography>
            {!session.persistent && (
                <Alert severity="info" sx={{ py: 0 }}>
                    La connexion prend fin à chaque redémarrage du serveur Helix : pour la conserver, définissez HELIX_SECRET sur le serveur.
                </Alert>
            )}
            {session.connected ? (
                <Button size="small" color="inherit" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Logout />} onClick={signOut} disabled={busy}>
                    Se déconnecter
                </Button>
            ) : (
                <Button variant="outlined" startIcon={<Login />} onClick={onSignIn}>Se connecter</Button>
            )}
        </Stack>
    );
}
