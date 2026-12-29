import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    FormControlLabel, Link, List, ListItemButton, ListItemIcon, ListItemText, Radio, Stack, Tab, Tabs, TextField, Typography,
} from "@mui/material";
import { OpenInNew, QrCode2, Refresh } from "@mui/icons-material";
import { toast } from "react-toastify";

import { CloudVacuum, errorMessage, QrStatus, vacuumApi, xiaomiApi } from "./api";
import { RADIUS } from "../../theme";

type Step = "checking" | "login" | "code" | "devices";

interface Props {
    open: boolean;
    onClose: () => void;
    /** "token": then choose the robot whose token to take. "login": sign-in only (for the map). */
    purpose: "token" | "login";
    robot: { id: string; name: string; ip?: string; model?: string };
    /** Signed in ("login"), or token saved ("token"). */
    onDone: () => void;
}

/**
 * Sign-in to the Xiaomi account (by QR code, or with the identifier and the
 * password, then a code when Xiaomi asks for one) to take the token of the
 * robot. The identifiers are only sent to Xiaomi and never kept; the server
 * keeps the session (encrypted when it has a secret) and renews it.
 */
export default function XiaomiAccountDialog({ open, onClose, purpose, robot, onDone }: Props) {
    const [step, setStep] = useState<Step>("checking");
    const [error, setError] = useState<string | null>(null);
    const [persistent, setPersistent] = useState(true);

    const afterLogin = useCallback(() => {
        if (purpose === "login") {
            toast.success("Connecté au compte Xiaomi");
            onDone();
        } else {
            setStep("devices");
        }
    }, [purpose, onDone]);

    useEffect(() => {
        if (!open) return;
        setError(null);
        setStep("checking");
        xiaomiApi.session()
            .then((session) => {
                setPersistent(session.persistent !== false);
                if (session.connected) afterLogin(); else setStep("login");
            })
            .catch(() => setStep("login"));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" scroll="paper">
            <DialogTitle>{purpose === "token" ? "Récupérer le jeton" : "Compte Xiaomi"}</DialogTitle>
            <DialogContent dividers>
                {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
                {step === "checking" && <Box sx={{ display: "grid", placeItems: "center", py: 4 }}><CircularProgress /></Box>}
                {(step === "login" || step === "code") && (
                    <LoginForm step={step} setStep={setStep} setError={setError} onConnected={afterLogin} persistent={persistent} />
                )}
                {step === "devices" && <DeviceChoice robot={robot} setError={setError} onSaved={onDone} onSignedOut={() => setStep("login")} />}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Fermer</Button>
            </DialogActions>
        </Dialog>
    );
}

function LoginForm({ step, setStep, setError, onConnected, persistent }: {
    step: "login" | "code";
    persistent: boolean;
    setStep: (step: Step) => void;
    setError: (error: string | null) => void;
    onConnected: () => void;
}) {
    const [tab, setTab] = useState<"qr" | "password">("qr");

    return (
        <Stack spacing={2}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Connectez Helix au compte Xiaomi Home où se trouve le robot. Vos identifiants ne sont transmis qu’à Xiaomi et ne sont
                jamais enregistrés.{" "}
                {persistent
                    ? "Le serveur Helix garde la connexion, chiffrée, et la renouvelle tout seul ; « Se déconnecter » l’efface."
                    : "La connexion prend fin au redémarrage du serveur Helix."}
            </Typography>
            {step === "login" && (
                <Tabs value={tab} onChange={(_e, value) => { setTab(value); setError(null); }} variant="fullWidth">
                    <Tab value="qr" label="QR code" />
                    <Tab value="password" label="Identifiant" />
                </Tabs>
            )}
            {step === "login" && tab === "qr" && <QrLogin setError={setError} onConnected={onConnected} />}
            {tab === "password" && <PasswordLogin step={step} setStep={setStep} setError={setError} onConnected={onConnected} />}
        </Stack>
    );
}

function QrLogin({ setError, onConnected }: { setError: (error: string | null) => void; onConnected: () => void }) {
    const [qr, setQr] = useState<{ id: string; image: string } | null>(null);
    const [status, setStatus] = useState<QrStatus | "loading">("loading");
    const current = useRef<string | null>(null);

    const start = useCallback(async () => {
        setStatus("loading");
        setError(null);
        try {
            const login = await xiaomiApi.startQr();
            current.current = login.id;
            setQr(login);
            setStatus("pending");
        } catch (e) {
            setError(errorMessage(e, "Xiaomi n’a pas donné de QR code."));
            setStatus("failed");
        }
    }, [setError]);

    useEffect(() => {
        start();
        return () => { if (current.current) xiaomiApi.cancelQr(current.current).catch(() => undefined); };
    }, [start]);

    useEffect(() => {
        if (status !== "pending" || !qr) return;
        const timer = window.setInterval(async () => {
            try {
                const next = await xiaomiApi.qrStatus(qr.id);
                if (next === "connected") {
                    current.current = null;
                    window.clearInterval(timer);
                    onConnected();
                } else if (next !== "pending") {
                    setStatus(next);
                }
            } catch { /* try again */ }
        }, 2000);
        return () => window.clearInterval(timer);
    }, [status, qr, onConnected]);

    return (
        <Stack spacing={1.5} sx={{ alignItems: "center" }}>
            <Box sx={{ width: 220, height: 220, borderRadius: RADIUS.md, bgcolor: "#fff", display: "grid", placeItems: "center", overflow: "hidden" }}>
                {status === "loading" && <CircularProgress />}
                {status === "pending" && qr && <img src={qr.image} alt="QR code de connexion Xiaomi" width={208} height={208} />}
                {(status === "expired" || status === "failed") && <QrCode2 sx={{ fontSize: 96, color: "grey.400" }} />}
            </Box>
            {status === "pending" && (
                <Typography variant="body2" sx={{ textAlign: "center" }}>
                    Dans l’application <b>Xiaomi Home</b>, ouvrez <b>Profil</b>, touchez l’icône de scan en haut à droite, visez ce QR code puis
                    confirmez la connexion.
                </Typography>
            )}
            {(status === "expired" || status === "failed") && (
                <Button startIcon={<Refresh />} variant="outlined" onClick={start}>
                    {status === "expired" ? "QR code expiré : en afficher un autre" : "Réessayer"}
                </Button>
            )}
        </Stack>
    );
}

function PasswordLogin({ step, setStep, setError, onConnected }: {
    step: "login" | "code";
    setStep: (step: Step) => void;
    setError: (error: string | null) => void;
    onConnected: () => void;
}) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [verifyUrl, setVerifyUrl] = useState("");
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);

    // Kept only while typing them.
    useEffect(() => () => { setPassword(""); setCode(""); }, []);

    const signIn = async (event: React.FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await xiaomiApi.login(username.trim(), password);
            setPassword("");
            onConnected();
        } catch (e: any) {
            const data = e?.response?.data;
            if (data?.twoFactor && data.url) {
                setPassword("");
                setVerifyUrl(data.url);
                setStep("code");
            } else {
                setError(errorMessage(e, "La connexion a échoué."));
            }
        } finally {
            setBusy(false);
        }
    };

    const verify = async (event: React.FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await xiaomiApi.loginWithCode(verifyUrl, code.trim());
            setCode("");
            onConnected();
        } catch (e) {
            setError(errorMessage(e, "Le code a été refusé."));
        } finally {
            setBusy(false);
        }
    };

    if (step === "code") {
        return (
            <Stack component="form" spacing={2} onSubmit={verify}>
                <Alert severity="info">
                    Xiaomi demande de confirmer cette connexion. Ouvrez la page Xiaomi, demandez l’envoi du code (e-mail ou SMS),
                    puis saisissez-le ici.
                </Alert>
                <Button variant="outlined" endIcon={<OpenInNew />} component={Link} href={verifyUrl} target="_blank" rel="noopener noreferrer">
                    Ouvrir la page Xiaomi
                </Button>
                <TextField label="Code reçu" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code"
                    slotProps={{ htmlInput: { inputMode: "numeric" } }} required autoFocus />
                <Stack direction="row" spacing={1}>
                    <Button onClick={() => { setStep("login"); setCode(""); }} disabled={busy}>Retour</Button>
                    <Button type="submit" variant="contained" disabled={busy || !code.trim()} sx={{ flex: 1 }}>
                        {busy ? <CircularProgress size={22} /> : "Valider le code"}
                    </Button>
                </Stack>
            </Stack>
        );
    }

    return (
        <Stack component="form" spacing={2} onSubmit={signIn} autoComplete="off">
            <TextField label="E-mail, téléphone ou identifiant Xiaomi" value={username} onChange={(e) => setUsername(e.target.value)}
                autoComplete="off" required />
            <TextField label="Mot de passe" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password" required />
            <Button type="submit" variant="contained" disabled={busy || !username.trim() || !password}>
                {busy ? <CircularProgress size={22} /> : "Se connecter"}
            </Button>
        </Stack>
    );
}

function DeviceChoice({ robot, setError, onSaved, onSignedOut }: {
    robot: { id: string; name: string; ip?: string; model?: string };
    setError: (error: string | null) => void;
    onSaved: () => void;
    onSignedOut: () => void;
}) {
    const [devices, setDevices] = useState<CloudVacuum[] | null>(null);
    const [chosen, setChosen] = useState<string | null>(null);
    const [updateAddress, setUpdateAddress] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async (refresh = false) => {
        setDevices(null);
        setError(null);
        try {
            const list = await xiaomiApi.vacuums(refresh);
            setDevices(list);
            // The robot at the same address, else the only one of the same model, else the only one.
            const sameIp = list.find((d) => robot.ip && d.ip === robot.ip);
            const sameModel = list.filter((d) => robot.model && d.model === robot.model);
            const guess = sameIp ?? (sameModel.length === 1 ? sameModel[0] : list.length === 1 ? list[0] : undefined);
            setChosen(guess?.did ?? null);
            setUpdateAddress(!!guess?.ip && guess.ip !== robot.ip);
        } catch (e: any) {
            if (e?.response?.status === 401) onSignedOut();
            setError(errorMessage(e, "Impossible de lire les appareils du compte Xiaomi."));
            setDevices([]);
        }
    }, [robot.ip, robot.model, setError, onSignedOut]);

    useEffect(() => { load(); }, [load]);

    const choose = (device: CloudVacuum) => {
        setChosen(device.did);
        setUpdateAddress(!!device.ip && device.ip !== robot.ip);
    };

    const save = async () => {
        if (!chosen) return;
        setBusy(true);
        setError(null);
        try {
            const result = await vacuumApi.tokenFromCloud(robot.id, chosen, updateAddress);
            toast.success(result?.unchanged ? `${robot.name} : le jeton était déjà à jour` : `${robot.name} : jeton enregistré`);
            onSaved();
        } catch (e) {
            setError(errorMessage(e, "Impossible d’enregistrer le jeton."));
        } finally {
            setBusy(false);
        }
    };

    const signOut = async () => {
        await xiaomiApi.logout().catch(() => undefined);
        onSignedOut();
    };

    if (!devices) return <Box sx={{ display: "grid", placeItems: "center", py: 4 }}><CircularProgress /></Box>;
    const device = devices.find((d) => d.did === chosen);

    return (
        <Stack spacing={2}>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Choisissez le robot correspondant à « {robot.name} ». Seul son jeton sera enregistré dans Helix.
            </Typography>
            {devices.length === 0 ? (
                <Alert severity="info">Aucun robot aspirateur dans ce compte Xiaomi.</Alert>
            ) : (
                <List disablePadding sx={{ border: 1, borderColor: "divider", borderRadius: RADIUS.md }}>
                    {devices.map((d) => (
                        <ListItemButton key={d.did} selected={d.did === chosen} onClick={() => choose(d)} disabled={!d.hasToken}>
                            <ListItemIcon sx={{ minWidth: 40 }}><Radio edge="start" checked={d.did === chosen} tabIndex={-1} /></ListItemIcon>
                            <ListItemText
                                primary={d.name}
                                secondary={[d.modelName && d.modelName !== d.name ? d.modelName : d.model, d.ip, d.online === false ? "hors ligne" : null, !d.hasToken ? "pas de jeton" : null,
                                    !d.supported ? "modèle non pris en charge" : null].filter(Boolean).join(" · ")}
                            />
                        </ListItemButton>
                    ))}
                </List>
            )}
            {device?.ip && device.ip !== robot.ip && (
                <FormControlLabel
                    control={<Checkbox checked={updateAddress} onChange={(e) => setUpdateAddress(e.target.checked)} />}
                    label={`Utiliser aussi l’adresse ${device.ip}${robot.ip ? ` (au lieu de ${robot.ip})` : ""}`}
                />
            )}
            <Button variant="contained" onClick={save} disabled={busy || !device}>
                {busy ? <CircularProgress size={22} /> : "Enregistrer le jeton"}
            </Button>
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
                <Button size="small" startIcon={<Refresh />} onClick={() => load(true)} disabled={busy}>Actualiser</Button>
                <Button size="small" color="inherit" onClick={signOut} disabled={busy}>Se déconnecter de Xiaomi</Button>
            </Stack>
        </Stack>
    );
}
