import { Application } from "express";
import { collectRoutes } from "./lib/api/openapi";

/** Lists the routes registered on the application, e.g. `GET /api/event/latest`. */
const getRoutes = (app: Application): string[] =>
    collectRoutes(app).map((route) => `${route.method.toUpperCase()} ${route.path}`);

export { getRoutes };
