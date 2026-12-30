import { Application, Router } from "express";
import { Model, Schema } from "mongoose";

import { isSoftDeletable } from "./softDelete";

/**
 * OpenAPI 3 documentation generated from the Express routing table.
 *
 * Every route registered on the application is discovered at runtime by walking
 * the Express router stack, so a new route shows up in the documentation without
 * any extra work. Routes can be enriched with:
 *  - `describeRouter()`: a tag (section) for every route below a router;
 *  - `describe()`: a summary, a request body, query parameters… for one handler;
 *  - CRUD handlers (see `CRUDRouting`) get their schemas from the Mongoose model.
 */

export type JsonSchema = Record<string, any>;

export type CrudOperation = "list" | "get" | "create" | "update" | "remove" | "schema" | "history" | "restore" | "trash" | "untrash" | "purge";

export interface QueryParameterDoc {
    name: string;
    description?: string;
    required?: boolean;
    schema?: JsonSchema;
}

export interface OperationDoc {
    summary?: string;
    description?: string;
    /** JSON schema of the request body (application/json). */
    body?: JsonSchema;
    query?: QueryParameterDoc[];
    /** Descriptions of path parameters, by name. */
    params?: Record<string, string>;
    /** Responses, by HTTP status code. */
    responses?: Record<string, { description: string; schema?: JsonSchema }>;
    /** Set on generic CRUD handlers: the schemas are generated from the model. */
    crud?: { operation: CrudOperation; model: Model<any> };
}

export interface RouterDoc {
    /** Section under which the routes of this router (and its sub-routers) are listed. */
    tag?: string;
    description?: string;
}

type Handler = (...args: any[]) => any;

const operationDocs = new WeakMap<Handler, OperationDoc>();
const routerDocs = new WeakMap<object, RouterDoc>();

/** Attaches documentation to a route handler and returns the handler unchanged. */
export function describe<H extends Handler>(handler: H, doc: OperationDoc): H {
    operationDocs.set(handler, { ...operationDocs.get(handler), ...doc });
    return handler;
}

/** Attaches documentation (tag) to a router and returns the router unchanged. */
export function describeRouter<R extends Router>(router: R, doc: RouterDoc): R {
    routerDocs.set(router, { ...routerDocs.get(router), ...doc });
    return router;
}

// ---------------------------------------------------------------------------
// Route discovery
// ---------------------------------------------------------------------------

export interface DiscoveredRoute {
    method: string;
    /** Express path, e.g. `/api/air/daikin/:id/information`. */
    path: string;
    handler?: Handler;
    tag?: string;
}

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

function joinPaths(prefix: string, path: string): string {
    const joined = `${prefix}/${path}`.replace(/\/+/g, "/");
    return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

function layerPath(layer: any): string | undefined {
    const raw = layer.rawPath ?? layer.path;
    if (typeof raw === "string") return raw;
    if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "string") return raw[0];
    return undefined;
}

function walk(stack: any[], prefix: string, tag: string | undefined, routes: DiscoveredRoute[]): void {
    for (const layer of stack) {
        if (layer.route) {
            const route = layer.route;
            const routePath = typeof route.path === "string" ? route.path : String(route.path);
            const fullPath = joinPaths(prefix, routePath);
            const methods = Object.keys(route.methods || {})
                .filter((m) => route.methods[m])
                .flatMap((m) => (m === "_all" ? HTTP_METHODS.slice(0, 5) : [m]));

            for (const method of methods) {
                const handlers = (route.stack || []).filter((l: any) => !l.method || l.method === method);
                const main = handlers.length > 0 ? handlers[handlers.length - 1].handle : undefined;
                routes.push({ method, path: fullPath, handler: main, tag });
            }
        } else if (layer.handle && Array.isArray(layer.handle.stack)) {
            const mountPath = layerPath(layer) ?? "";
            const doc = routerDocs.get(layer.handle);
            walk(layer.handle.stack, joinPaths(prefix, mountPath), doc?.tag ?? tag, routes);
        }
    }
}

function routerStack(app: Application): any[] {
    const router: any = (app as any).router ?? (app as any)._router;
    return router?.stack ?? [];
}

/** Lists every route registered on the application. */
export function collectRoutes(app: Application): DiscoveredRoute[] {
    const routes: DiscoveredRoute[] = [];
    walk(routerStack(app), "", undefined, routes);
    return routes;
}

// ---------------------------------------------------------------------------
// Mongoose schema -> JSON schema
// ---------------------------------------------------------------------------

const OBJECT_ID: JsonSchema = { type: "string", pattern: "^[0-9a-fA-F]{24}$", example: "65a1f0c2e4b0a1b2c3d4e5f6" };

function schemaTypeToJson(type: any): JsonSchema {
    let json: JsonSchema;

    switch (type.instance) {
        case "String":
            json = { type: "string" };
            if (Array.isArray(type.enumValues) && type.enumValues.length > 0) json.enum = type.enumValues;
            break;
        case "Number":
            json = { type: "number" };
            break;
        case "Boolean":
            json = { type: "boolean" };
            break;
        case "Date":
            json = { type: "string", format: "date-time" };
            break;
        case "ObjectId":
        case "ObjectID":
            json = { ...OBJECT_ID };
            break;
        case "UUID":
            json = { type: "string", format: "uuid" };
            break;
        case "Buffer":
            json = { type: "string", format: "binary" };
            break;
        case "Map":
            json = { type: "object", additionalProperties: true };
            break;
        case "Embedded":
            json = mongooseSchemaToJson(type.schema);
            break;
        case "Array":
            if (type.schema) {
                json = { type: "array", items: mongooseSchemaToJson(type.schema) };
            } else if (type.embeddedSchemaType) {
                json = { type: "array", items: schemaTypeToJson(type.embeddedSchemaType) };
            } else {
                json = { type: "array", items: {} };
            }
            break;
        case "Mixed":
        default:
            json = { type: "object", additionalProperties: true };
    }

    const defaultValue = type.defaultValue;
    if (defaultValue !== undefined && typeof defaultValue !== "function") {
        json.default = defaultValue;
    }

    // Documentation and form hints declared on the Mongoose path.
    const options = type.options ?? {};
    // `x-visibleWhen` (shown only when other fields have these values) and `x-enumLabels` (labels of an enum): for the app's forms.
    for (const key of ["title", "description", "format", "readOnly", "example", "minLength", "maxLength", "x-visibleWhen", "x-enumLabels"]) {
        if (options[key] !== undefined) json[key] = options[key];
    }
    if (typeof options.min === "number") json.minimum = options.min;
    if (typeof options.max === "number") json.maximum = options.max;

    return json;
}

/** Converts a Mongoose schema into a JSON schema (OpenAPI 3.0 flavour). */
export function mongooseSchemaToJson(schema: Schema): JsonSchema {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];

    schema.eachPath((path: string, type: any) => {
        if (path === "__v" || type.options?.hidden === true) return;

        // Nested (non sub-document) objects are flattened by Mongoose as `a.b`.
        const parts = path.split(".");
        let target = properties;
        for (const part of parts.slice(0, -1)) {
            target[part] = target[part] ?? { type: "object", properties: {} };
            target = target[part].properties;
        }

        const leaf = parts[parts.length - 1];
        target[leaf] = schemaTypeToJson(type);

        if (path === "_id") {
            target[leaf].readOnly = true; // generated by the server
            delete target[leaf].default;
        } else if (type.isRequired === true && parts.length === 1) {
            required.push(path);
        }
    });

    const json: JsonSchema = { type: "object", properties };
    if (required.length > 0) json.required = required;
    return json;
}

// ---------------------------------------------------------------------------
// OpenAPI document
// ---------------------------------------------------------------------------

export interface OpenApiInfo {
    title: string;
    version: string;
    description?: string;
}

function toOpenApiPath(path: string): { path: string; params: string[] } {
    const params: string[] = [];
    const converted = path.replace(/:(\w+)/g, (_match, name: string) => {
        params.push(name);
        return `{${name}}`;
    });
    return { path: converted, params };
}

function defaultTag(path: string): string {
    const segments = path.split("/").filter((s) => s && s !== "api" && !s.startsWith(":"));
    return segments[0] ?? "default";
}

function crudOperation(doc: OperationDoc, schemaRef: JsonSchema, modelName: string): any {
    const { operation } = doc.crud!;
    const error500 = { description: "Server error", content: { "text/plain": { schema: { type: "string" } } } };
    const notFound = { description: `${modelName} not found` };
    const badId = { description: "`id` is not a valid ObjectId" };

    switch (operation) {
        case "list":
            return {
                summary: `List all ${modelName} documents`,
                responses: {
                    "200": { description: "OK", content: { "application/json": { schema: { type: "array", items: schemaRef } } } },
                    "500": error500,
                },
            };
        case "get":
            return {
                summary: `Get ${modelName} by id`,
                responses: {
                    "200": { description: "OK", content: { "application/json": { schema: schemaRef } } },
                    "400": badId,
                    "404": notFound,
                    "500": error500,
                },
            };
        case "create":
            return {
                summary: `Create ${modelName}`,
                requestBody: { required: true, content: { "application/json": { schema: schemaRef } } },
                responses: {
                    "201": { description: "Created", content: { "application/json": { schema: schemaRef } } },
                    "500": error500,
                },
            };
        case "update":
            return {
                summary: `Update ${modelName}`,
                description: "Partial update: only the given fields are changed.",
                requestBody: { required: true, content: { "application/json": { schema: schemaRef } } },
                responses: { "200": { description: "Updated" }, "400": badId, "404": notFound, "500": error500 },
            };
        case "remove":
            return isSoftDeletable(doc.crud!.model.schema) ? {
                summary: `Move a ${modelName} to the trash`,
                description: "Soft deletion: the device is left out of every list and action, and can be restored from the trash.",
                responses: { "200": { description: "In the trash", content: { "application/json": { schema: schemaRef } } }, "400": badId, "404": notFound, "500": error500 },
            } : {
                summary: `Delete ${modelName}`,
                responses: { "200": { description: "Deleted" }, "400": badId, "404": notFound, "500": error500 },
            };
        case "trash":
            return {
                summary: `${modelName} documents in the trash`,
                description: "Most recently deleted first; `deletedAt` tells when.",
                responses: {
                    "200": { description: "OK", content: { "application/json": { schema: { type: "array", items: schemaRef } } } },
                    "500": error500,
                },
            };
        case "untrash":
            return {
                summary: `Restore a ${modelName} from the trash`,
                responses: { "200": { description: "Restored", content: { "application/json": { schema: schemaRef } } }, "400": badId, "404": { description: `No ${modelName} with this id in the trash` }, "500": error500 },
            };
        case "purge":
            return {
                summary: `Delete a ${modelName} of the trash for good`,
                description: "Only a document already in the trash can be deleted for good; its configuration history goes with it.",
                responses: { "200": { description: "Deleted" }, "400": badId, "404": { description: `No ${modelName} with this id in the trash` }, "500": error500 },
            };
        case "schema":
            return {
                summary: `JSON schema of ${modelName}`,
                description: "Used by the app to build the edition form (required fields, types, formats, labels).",
                responses: { "200": { description: "JSON schema", content: { "application/json": { schema: { type: "object" } } } } },
            };
        case "history": {
            const version = {
                type: "object",
                properties: {
                    _id: { ...OBJECT_ID, readOnly: true },
                    createdAt: { type: "string", format: "date-time", description: "When this configuration was replaced" },
                    data: schemaRef,
                },
            };
            return {
                summary: `Previous configurations of a ${modelName}`,
                description: "The last configurations replaced by an update or a restoration, most recent first (3 at most).",
                responses: {
                    "200": { description: "OK", content: { "application/json": { schema: { type: "array", items: version } } } },
                    "400": badId,
                    "404": notFound,
                    "500": error500,
                },
            };
        }
        case "restore":
            return {
                summary: `Restore a previous configuration of a ${modelName}`,
                description: "The current configuration is added to the history, so the restoration can be undone.",
                responses: {
                    "200": { description: "Restored", content: { "application/json": { schema: schemaRef } } },
                    "400": { description: "Invalid identifier, or the version does not pass the current validation rules" },
                    "404": { description: `${modelName} or version not found` },
                    "500": error500,
                },
            };
    }
}

/** Builds the OpenAPI 3 document describing every route of the application. */
export function buildOpenApiDocument(app: Application, info: OpenApiInfo): Record<string, any> {
    const paths: Record<string, Record<string, any>> = {};
    const schemas: Record<string, JsonSchema> = {};
    const tags = new Set<string>();

    const docRoutes = (r: DiscoveredRoute) => r.path.startsWith("/api/");

    for (const route of collectRoutes(app).filter(docRoutes)) {
        if (route.method === "head" || route.method === "options") continue;

        const { path, params } = toOpenApiPath(route.path);
        const doc: OperationDoc = (route.handler && operationDocs.get(route.handler)) || {};
        const tag = route.tag ?? defaultTag(route.path);
        tags.add(tag);

        let operation: any;
        if (doc.crud) {
            const modelName = doc.crud.model.modelName;
            if (!schemas[modelName]) schemas[modelName] = mongooseSchemaToJson(doc.crud.model.schema);
            operation = crudOperation(doc, { $ref: `#/components/schemas/${modelName}` }, modelName);
        } else {
            operation = {
                summary: doc.summary ?? `${route.method.toUpperCase()} ${path}`,
                responses: {},
            };
            if (doc.description) operation.description = doc.description;
            if (doc.body) {
                operation.requestBody = { required: true, content: { "application/json": { schema: doc.body } } };
            }
            for (const [status, response] of Object.entries(doc.responses ?? {})) {
                operation.responses[status] = { description: response.description };
                if (response.schema) {
                    operation.responses[status].content = { "application/json": { schema: response.schema } };
                }
            }
            if (Object.keys(operation.responses).length === 0) {
                operation.responses["200"] = { description: "OK" };
            }
        }

        operation.tags = [tag];
        operation.operationId = `${route.method}${path.replace(/[{}]/g, "").replace(/[^a-zA-Z0-9]+(.)?/g, (_m, c) => (c ? c.toUpperCase() : ""))}`;

        const parameters: any[] = params.map((name) => ({
            name,
            in: "path",
            required: true,
            description: doc.params?.[name] ?? (name.toLowerCase().endsWith("id") ? "Identifier (ObjectId)" : undefined),
            schema: { type: "string" },
        }));
        for (const q of doc.query ?? []) {
            parameters.push({ name: q.name, in: "query", required: q.required ?? false, description: q.description, schema: q.schema ?? { type: "string" } });
        }
        if (parameters.length > 0) operation.parameters = parameters;

        paths[path] = paths[path] ?? {};
        paths[path][route.method] = operation;
    }

    return {
        openapi: "3.0.3",
        info,
        servers: [{ url: "/" }],
        tags: [...tags].sort().map((name) => ({ name })),
        paths,
        components: { schemas },
    };
}
