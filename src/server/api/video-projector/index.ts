import * as express from 'express';

import { describe } from "../../lib/api/openapi";
import { allModels } from "../../lib/video-projector/models";
import EpsonApi from './epson';
import ViewSonicApi from './viewsonic';

const router = express.Router();

router.get('/models', describe(async (_req: express.Request, res: express.Response) => res.status(200).json(allModels()), {
    summary: "The models of video projectors Helix can drive, by brand, and what each allows",
}));
router.use('/viewsonic', ViewSonicApi);
router.use('/epson', EpsonApi);

export default router;
