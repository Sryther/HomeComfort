import express, { Router } from 'express';
import redoc from 'redoc-express';
import swaggerUi from 'swagger-ui-express';
import cors from 'cors';
import getPackageVersion from '@jsbits/get-package-version'

import AirApi from './air';
import CleaningApi from './cleaning';
import EventApi from './event';
import RoomsApi from './rooms';
import LayoutsApi from './layouts';
import LightApi from './light';
import NetworkApi from './network';
import SceneApi from './scene';
import SchedulesApi from './schedule';
import ProjectionScreenApi from './projection-screen';
import VideoProjectorApi from './video-projector';
import DiscoveryApi from './discovery';
import XiaomiApi from './xiaomi';
import NotificationsApi from './notifications';
import schedulesAndScenesInterceptor from "../lib/api/middlewares/schedules-and-scenes";
import addPropertiesToRequestInterceptor from "../lib/api/middlewares/add-properties-to-request";
import saveEventsInterceptor from "../lib/api/middlewares/save-events";
import { buildOpenApiDocument } from "../lib/api/openapi";
import { errorHandler, notFoundHandler } from "../lib/api/errors";
import { log } from "../lib/logger";
import { deviceChanged, liveHandler } from "../lib/live/LiveHub";
import { describe } from "../lib/api/openapi";

const App = express();
const router = Router();

// Middlewares.
App.use(cors());
// One journal line per request, when it is answered (reads that went well:
// DEBUG only, the app reads often).
App.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
        const line = `${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start} ms)`;
        if (req.method === "GET" && res.statusCode < 400) log.debug("HTTP", line);
        else log.info("HTTP", line);
        // Every screen sees the change at once (see /api/live).
        if (req.method !== "GET" && res.statusCode < 400) deviceChanged(req.originalUrl);
    });
    next();
});
App.use(express.json({ limit: "10mb" }));
App.use(express.urlencoded({ extended: true }));
// Express 5 leaves `req.body` undefined when there is no body to parse: keep the
// Express 4 behaviour (empty object) the handlers and interceptors rely on.
App.use((req, _res, next) => {
    if (req.body === undefined) req.body = {};
    next();
});
// Live states (Server-Sent Events): before the interceptors, the stream is not an action.
App.get('/api/live', describe(liveHandler, {
    summary: "Stream of the states of the devices (Server-Sent Events)",
    description: "`topics`: GET routes giving a state, separated by commas (e.g. `/air/daikin/<id>/information,/cleaning/roborocks/devices/<id>/capabilities/state`). The server reads them while someone follows them and sends `event: state` `{ topic, ok, status, data | message, at }` when they change, and at once after an action on the device. Also sends `event: notification` (end of cleaning, robot error).",
    query: [{ name: "topics", description: "Routes to follow, separated by commas" }],
    responses: { "200": { description: "text/event-stream" } },
}));
App.use(addPropertiesToRequestInterceptor);
App.use(saveEventsInterceptor);
App.use(schedulesAndScenesInterceptor);

// Sub routers.
router.use('/air', AirApi);
router.use('/cleaning', CleaningApi);
router.use('/discovery', DiscoveryApi);
router.use('/event', EventApi);
router.use('/layouts', LayoutsApi);
router.use('/light', LightApi);
router.use('/network', NetworkApi);
router.use('/notifications', NotificationsApi);
router.use('/scene', SceneApi);
router.use('/schedule', SchedulesApi);
router.use('/projection-screen', ProjectionScreenApi);
router.use('/rooms', RoomsApi);
router.use('/video-projector', VideoProjectorApi);
router.use('/xiaomi/cloud', XiaomiApi);

// Final path.
App.use('/api', router);
// An API route that does not exist.
App.use('/api', notFoundHandler);

// Documentation (OpenAPI 3, generated from the registered routes).
const apiDescription = `Helix server API.

Every action route (\`POST\`/\`PUT\`/\`DELETE\`) also accepts these optional body fields:

- \`cronExpression\` (+ \`description\`): instead of running the action now, schedule it
  (a *Schedule* is created and returned);
- \`sceneId\` (+ \`order\`, \`description\`): instead of running the action now, add it
  to the given *Scene* (the updated scene is returned).`;

let openApiDocument: Record<string, any> | undefined;
const getOpenApiDocument = () => {
    // Built on first use, once every route has been registered.
    openApiDocument ??= buildOpenApiDocument(App, {
        title: 'Helix',
        version: getPackageVersion(),
        description: apiDescription,
    });
    return openApiDocument;
};

App.get('/api-docs.json', (_req, res) => {
    res.json(getOpenApiDocument());
});

App.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(undefined, { swaggerOptions: { url: '/api-docs.json' } })
);

App.get(
    '/docs',
    redoc({
        title: 'Helix API Docs',
        specUrl: '/api-docs.json'
    })
);

// Errors thrown by the routes and the middlewares (and JSON bodies that can't be read).
App.use(errorHandler);

export default App;
