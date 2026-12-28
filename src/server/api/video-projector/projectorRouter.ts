import { Request, Response } from "express";
import { Model } from "mongoose";

import CRUDRouting from "../../lib/api/CRUDRouting";
import { badRequest, notFound, sendError } from "../../lib/api/errors";
import { describe, describeRouter } from "../../lib/api/openapi";
import { projectorFor } from "../../lib/video-projector/models";
import { VideoProjector } from "../../lib/video-projector/VideoProjector";

/**
 * The routes of a brand of video projectors: the configuration (CRUD), and the
 * same commands for every brand and model; a model that does not have one
 * answers 400.
 */
export function projectorRouter(brand: string, ProjectorModel: Model<any>, tag: string) {
    const router = describeRouter(CRUDRouting.createRouter(new CRUDRouting.CRUDRouter<typeof ProjectorModel>(ProjectorModel)), { tag });
    const scope = brand.toUpperCase();

    const withProjector = (fallback: string, handler: (projector: VideoProjector, req: Request, res: Response) => Promise<Response>) =>
        async (req: Request, res: Response): Promise<Response> => {
            try {
                const device = await ProjectorModel.findById(req.params.id);
                if (!device) return notFound(res, "Vidéoprojecteur introuvable.");
                return await handler(projectorFor(brand, device), req, res);
            } catch (error: any) {
                return sendError(res, scope, error, fallback);
            }
        };

    router.post("/:id/power-on", describe(withProjector("Impossible d’allumer le vidéoprojecteur.", async (projector, _req, res) => {
        await projector.powerOn();
        return res.sendStatus(200);
    }), { summary: "Power the projector on" }));

    router.post("/:id/power-off", describe(withProjector("Impossible d’éteindre le vidéoprojecteur.", async (projector, _req, res) => {
        await projector.powerOff();
        return res.sendStatus(200);
    }), { summary: "Power the projector off" }));

    router.get("/:id/state", describe(withProjector("Impossible de lire l’état du vidéoprojecteur.", async (projector, _req, res) => {
        return res.status(200).send(await projector.simpleState());
    }), { summary: "Read the power state of the projector: `ON`, `OFF` or `UNKNOWN` (text)" }));

    router.get("/:id/information", describe(withProjector("Impossible de lire l’état du vidéoprojecteur.", async (projector, _req, res) => {
        return res.status(200).json(await projector.information());
    }), {
        summary: "Read the state of the projector and what its model allows",
        description: "`power`: `on`, `off`, `warming`, `cooling`, `error` or `unknown`; `capabilities` says what the model allows (`sources`, `mute`, `detailedPower`). Depending on the model: `source`, `sources`, `muted`, `lightSourceHours`, `fault`, `serialNumber`.",
    }));

    router.post("/:id/source", describe(withProjector("Impossible de changer d’entrée.", async (projector, req, res) => {
        const source = req.body?.source;
        if (typeof source !== "string" || !source) return badRequest(res, "Indiquez l’entrée (`source`, son code, par exemple 30 pour HDMI1).");
        await projector.setSource(source, { waitUntilOn: req.body?.waitUntilOn === true });
        return res.sendStatus(200);
    }), {
        summary: "Choose the input shown (models with `capabilities.sources`)",
        body: { type: "object", required: ["source"], properties: {
            source: { type: "string", description: "Code of the input, from `sources` of /information" },
            waitUntilOn: { type: "boolean", description: "While the projector warms up, wait for it to be on (routines)" },
        } },
    }));

    router.post("/:id/mute", describe(withProjector("Impossible de couper ou rétablir l’image.", async (projector, req, res) => {
        const enabled = req.body?.enabled;
        if (typeof enabled !== "boolean") return badRequest(res, "Indiquez `enabled` : true pour couper l’image, false pour la rétablir.");
        await projector.setMute(enabled);
        return res.sendStatus(200);
    }), {
        summary: "Cut the picture and sound, or bring them back (models with `capabilities.mute`)",
        body: { type: "object", required: ["enabled"], properties: { enabled: { type: "boolean" } } },
    }));

    return router;
}
