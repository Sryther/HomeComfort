import { Request, Response, Router } from "express";

import Notification from "../../data/models/notification/Notification";
import PushSubscription from "../../data/models/notification/PushSubscription";
import { badRequest, notFound, sendError } from "../../lib/api/errors";
import { describe, describeRouter } from "../../lib/api/openapi";
import { toJSON } from "../../lib/notifications";
import { publicKey, sendPush, subscriptionId } from "../../lib/notifications/push";
import { hasSecret } from "../../lib/secrets";

const SCOPE = "NOTIFY";
const router = describeRouter(Router(), { tag: "Notifications" });

/** GET /notifications?limit=50 */
router.get("/", describe(async (req: Request, res: Response) => {
    try {
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
        const docs = await Notification.find().sort({ at: -1 }).limit(limit);
        return res.status(200).json(docs.map(toJSON));
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible de lire les notifications.");
    }
}, {
    summary: "The latest notifications (end of cleaning, robot error…), newest first; kept 30 days",
    query: [{ name: "limit", description: "How many (50 by default, 200 at most)" }],
}));

/** GET /notifications/push */
router.get("/push", describe(async (_req: Request, res: Response) => {
    try {
        const key = await publicKey();
        return res.status(200).json(key
            ? { available: true, publicKey: key }
            : { available: false, reason: hasSecret() ? "Les clés Web Push n’ont pas pu être créées (voir le journal du serveur)." : "Le serveur n’a pas de secret (HELIX_SECRET) pour garder ses clés Web Push." });
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible de lire la configuration des notifications.");
    }
}, {
    summary: "Whether the phones can receive the notifications when the app is closed (Web Push), and the key to subscribe with",
    responses: { "200": { description: "`{ available, publicKey? , reason? }`" } },
}));

/** GET /notifications/push/subscriptions */
router.get("/push/subscriptions", describe(async (_req: Request, res: Response) => {
    try {
        const subscriptions = await PushSubscription.find().sort({ createdAt: 1 }).lean();
        return res.status(200).json(subscriptions.map((s) => ({ id: s._id, label: s.label, createdAt: s.createdAt, lastSuccessAt: s.lastSuccessAt })));
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible de lire les appareils abonnés.");
    }
}, { summary: "The browsers that receive the notifications (without their keys)" }));

/** POST /notifications/push/subscriptions {subscription, label} */
router.post("/push/subscriptions", describe(async (req: Request, res: Response) => {
    const subscription = req.body?.subscription;
    const endpoint = subscription?.endpoint;
    const keys = subscription?.keys;
    if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || endpoint.length > 2000
        || typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string" || keys.p256dh.length > 200 || keys.auth.length > 100) {
        return badRequest(res, "L’abonnement du navigateur est incomplet.");
    }
    try {
        const id = subscriptionId(endpoint);
        const label = typeof req.body?.label === "string" ? req.body.label.slice(0, 200) : undefined;
        await PushSubscription.findByIdAndUpdate(id, { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, label, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
        return res.status(201).json({ id });
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible d’enregistrer cet appareil.");
    }
}, {
    summary: "Subscribe a browser to the notifications (Web Push)",
    body: { type: "object", properties: { subscription: { type: "object", description: "PushSubscription.toJSON() of the browser" }, label: { type: "string" } }, required: ["subscription"] },
    responses: { "201": { description: "`{ id }`" } },
}));

/** DELETE /notifications/push/subscriptions/:id */
router.delete("/push/subscriptions/:id", describe(async (req: Request, res: Response) => {
    try {
        await PushSubscription.deleteOne({ _id: String(req.params.id) });
        return res.sendStatus(200);
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible de désabonner cet appareil.");
    }
}, { summary: "Unsubscribe a browser" }));

/** POST /notifications/push/subscriptions/:id/test */
router.post("/push/subscriptions/:id/test", describe(async (req: Request, res: Response) => {
    try {
        const id = String(req.params.id);
        if (!(await PushSubscription.exists({ _id: id }))) return notFound(res, "Cet appareil n’est plus abonné : réactivez les notifications.");
        const sent = await sendPush({ title: "Helix", body: "Les notifications arrivent bien sur cet appareil.", tag: "test", url: "#/home" }, id);
        if (!sent) return sendError(res, SCOPE, new Error("push not delivered"), "Le service de notifications du navigateur a refusé l’envoi.");
        return res.status(200).json({ sent });
    } catch (error) {
        return sendError(res, SCOPE, error, "Impossible d’envoyer la notification de test.");
    }
}, { summary: "Send a test notification to a browser" }));

export default router;
