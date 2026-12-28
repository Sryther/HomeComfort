import { Types } from 'mongoose';
import {Request, Response, NextFunction} from "express";

import Composition from "../../../data/models/layouts/Composition";
import Map from "../../../data/models/layouts/Map";
import CRUDRouting from "../../../lib/api/CRUDRouting";
import { notFound, sendError } from "../../../lib/api/errors";

class CompositionsCRUDRouter extends CRUDRouting.CRUDRouter<typeof Composition> {
    constructor() {
        super(Composition);
    }

    public async create (req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const maps: Types.ObjectId[] = Array.isArray(req.body.maps) ? req.body.maps : [];
            const foundMaps = (await Promise.all(maps.map((map) => Map.findById(map)))).filter(Boolean);

            if (foundMaps.length !== maps.length) {
                return notFound(res, "Une ou plusieurs cartes sont introuvables.");
            }

            const composition = new Composition({
                name: req.body.name,
                maps: req.body.maps
            });

            await composition.save();

            return res.status(201).send(composition);
        } catch (e) {
            return sendError(res, "COMPOSITION", e, "Impossible de créer cette composition.", Composition.schema);
        }
    };
}

export default CompositionsCRUDRouter;
