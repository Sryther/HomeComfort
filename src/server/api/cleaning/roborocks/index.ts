import * as express from 'express';
import * as miio from 'miio';
import {Request, Response, NextFunction} from "express";

import DevicesApi from './devices';
import { describe, describeRouter } from "../../../lib/api/openapi";

const router = describeRouter(express.Router(), { tag: "Cleaning - Roborock" });

router.use('/devices', DevicesApi);

router.get('/browse', describe(async (req: Request, res: Response, next: NextFunction) => {
    try {
        const devices = miio.browse();

        res.status(200).send(devices);
    } catch (e) {
        return res.status(500).send(e);
    }
}, { summary: "Browse the Xiaomi (miIO) devices on the local network" }));

export default router;
