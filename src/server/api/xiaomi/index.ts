import * as express from "express";
import { Request, Response } from "express";

import { describe, describeRouter } from "../../lib/api/openapi";
import { log } from "../../lib/logger";
import { CloudLoginError, TwoFactorRequiredError, XiaomiCloud } from "../../lib/xiaomi/cloud/XiaomiCloud";
import { cancelQrLogin, clearSession, cloudDevices, NotSignedInError, qrLogin, sessionInfo, setSession, startQrLogin, syncSession } from "../../lib/xiaomi/cloud/session";
import { MIOT_VACUUMS } from "../../lib/xiaomi/vacuum";

/**
 * Sign-in to the Xiaomi account (Mi Home / Xiaomi Home), to read the tokens of
 * the devices and the robot maps. The identifiers are only sent to Xiaomi:
 * they are not stored, not logged and not recorded in the history (see the
 * save-events middleware). The session is kept in memory and, encrypted, in
 * the database when the server has a secret (see lib/xiaomi/cloud/session).
 */

const SCOPE = "XIAOMI";
const router = describeRouter(express.Router(), { tag: "Xiaomi account" });

const failure = (res: Response, error: any) => {
    if (error instanceof TwoFactorRequiredError) return res.status(401).json({ twoFactor: true, url: error.url, message: "Xiaomi a envoyé un code de vérification : ouvrez le lien, puis saisissez le code reçu." });
    if (error instanceof CloudLoginError) return res.status(401).json({ message: error.message, reason: error.reason });
    if (error instanceof NotSignedInError) return res.status(401).json({ message: "Connectez-vous au compte Xiaomi." });
    log.error(SCOPE, `Xiaomi cloud: ${error?.message ?? error}`);
    if (error?.name === "TimeoutError") return res.status(504).json({ message: "Les serveurs Xiaomi ne répondent pas." });
    return res.status(502).json({ message: `Erreur des serveurs Xiaomi : ${error?.message ?? error}` });
};

router.get("/session", describe(async (_req: Request, res: Response) => {
    await syncSession();
    return res.status(200).json(sessionInfo());
}, {
    summary: "Whether Helix is signed in to the Xiaomi account",
    responses: { "200": { description: "`{ connected, since?, renewable? (renewed without the password), persistent (kept between restarts) }`" } },
}));

router.delete("/session", describe(async (_req: Request, res: Response) => {
    await clearSession();
    return res.status(200).json(sessionInfo());
}, { summary: "Sign out of the Xiaomi account (erases the saved session)" }));

router.post("/login", describe(async (req: Request, res: Response) => {
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");
    if (!username || !password) return res.status(400).json({ message: "Saisissez l’identifiant et le mot de passe du compte Xiaomi." });
    try {
        await setSession(await new XiaomiCloud().login(username, password));
        return res.status(200).json(sessionInfo());
    } catch (error) {
        return failure(res, error);
    }
}, {
    summary: "Sign in with the Xiaomi account identifier and password (not stored)",
    body: { type: "object", required: ["username", "password"], properties: { username: { type: "string" }, password: { type: "string", format: "password" } } },
    responses: { "200": { description: "Signed in" }, "401": { description: "Refused, or `{ twoFactor: true, url }`: a code was sent, see /login/code" } },
}));

router.post("/login/code", describe(async (req: Request, res: Response) => {
    const url = String(req.body?.url ?? "");
    const code = String(req.body?.code ?? "").trim();
    if (!url || !code) return res.status(400).json({ message: "Saisissez le code reçu." });
    try {
        if (new URL(url).protocol !== "https:" && !process.env.XIAOMI_ACCOUNT_URL) return res.status(400).json({ message: "Lien de vérification inattendu." });
        await setSession(await new XiaomiCloud().loginWithCode(url, code));
        return res.status(200).json(sessionInfo());
    } catch (error) {
        return failure(res, error);
    }
}, {
    summary: "Finish a sign-in with the verification code Xiaomi sent by e-mail or SMS",
    body: { type: "object", required: ["url", "code"], properties: { url: { type: "string", description: "`url` of the 401 answer of /login" }, code: { type: "string" } } },
}));

router.post("/login/qr", describe(async (_req: Request, res: Response) => {
    try {
        const login = await startQrLogin();
        return res.status(200).json({ id: login.id, image: login.image, loginUrl: login.loginUrl, expiresAt: new Date(login.expiresAt).toISOString(), status: login.status });
    } catch (error) {
        return failure(res, error);
    }
}, {
    summary: "Start a sign-in by QR code, to scan with the Xiaomi Home app",
    responses: { "200": { description: "`{ id, image (URL of the QR code), loginUrl, expiresAt }`; then poll GET /login/qr/{id}" } },
}));

router.get("/login/qr/:id", describe((req: Request, res: Response) => {
    const login = qrLogin(String(req.params.id));
    if (!login) return res.status(404).json({ status: "expired" });
    return res.status(200).json({ status: login.status });
}, { summary: "State of a sign-in by QR code: pending, connected, expired or failed" }));

router.delete("/login/qr/:id", describe((req: Request, res: Response) => {
    cancelQrLogin(String(req.params.id));
    return res.sendStatus(204);
}, { summary: "Give up a sign-in by QR code" }));

router.get("/devices", describe(async (req: Request, res: Response) => {
    try {
        const devices = await cloudDevices(req.query.refresh === "true");
        return res.status(200).json(devices
            .filter((d) => req.query.kind !== "vacuum" || /\.vacuum\./.test(d.model))
            .map((d) => ({
                did: d.did, name: d.name, model: d.model, ip: d.localip, online: d.isOnline, country: d.country,
                hasToken: !!d.token && /^[0-9a-f]{32}$/i.test(d.token),
                supported: !!MIOT_VACUUMS[d.model] || /^(rockrobo|roborock)\.vacuum\./.test(d.model),
                modelName: MIOT_VACUUMS[d.model]?.name,
            })));
    } catch (error) {
        return failure(res, error);
    }
}, {
    summary: "List the devices of the Xiaomi account (without their tokens)",
    query: [{ name: "kind", description: "`vacuum` for the robot vacuums only" }, { name: "refresh", description: "`true` to ask Xiaomi again" }],
}));

export default router;
