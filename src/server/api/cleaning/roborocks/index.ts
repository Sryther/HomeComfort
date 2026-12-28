import * as express from 'express';
import { Request, Response } from "express";

import DevicesApi from './devices';
import { describe, describeRouter } from "../../../lib/api/openapi";
import { discover } from "../../../lib/xiaomi/miio/MiioClient";
import { sendError } from "../../../lib/api/errors";

const router = describeRouter(express.Router(), { tag: "Cleaning - Xiaomi robot vacuums" });

router.use('/devices', DevicesApi);

router.get('/browse', describe(async (req: Request, res: Response) => {
    try {
        const seconds = Math.min(10, Math.max(1, Number(req.query.seconds) || 3));
        return res.status(200).send(await discover(seconds * 1000));
    } catch (e: any) {
        return sendError(res, "MIIO", e, "Impossible de chercher les appareils Xiaomi sur le réseau.");
    }
}, {
    summary: "Look for the Xiaomi (miIO) devices on the local network",
    description: "Recent devices do not give their token: it is read from the Xiaomi account (see /api/xiaomi/cloud and POST /devices/{id}/cloud-token).",
    query: [{ name: "seconds", description: "How long to listen, 3 seconds by default (1 to 10)" }],
}));

export default router;
