import * as express from "express";
import {Request, Response, NextFunction, Router} from "express";
import {Model as MongooseModel, Types} from "mongoose";
import _ from "lodash";
import ObjectIdVerifier from "./ObjectIdVerifier";
import ConfigurationHistory from "./ConfigurationHistory";
import { CrudOperation, describe, mongooseSchemaToJson } from "./openapi";
import { notFound, sendError } from "./errors";
import { maskSecrets, secretPathsOf, SECRET_MASK } from "./secretFields";
import { DELETED_AT, IN_TRASH, isSoftDeletable } from "./softDelete";

/** Compares two configurations (ObjectIds and dates compared by value). */
const sameConfiguration = (a: Record<string, any>, b: Record<string, any>): boolean =>
    _.isEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

interface ICRUDRouting {
    get (req: Request, res: Response, next: NextFunction): any;
    all (req: Request, res: Response, next: NextFunction): any;
    create (req: Request, res: Response, next: NextFunction): any;
    update (req: Request, res: Response, next: NextFunction): any;
    remove (req: Request, res: Response, next: NextFunction): any;
}

export interface CRUDRouterOptions {
    /** Limits the lists (and the trash) to the documents of the request, e.g. the lights of a bridge. */
    scope?: (req: Request) => Record<string, unknown>;
    /** Called once a document has been deleted for good, e.g. to delete what depends on it. */
    onPurged?: (item: any) => Promise<void>;
}

class CRUDRouter<M extends MongooseModel<any>> implements ICRUDRouting {
    Model: M;
    options: CRUDRouterOptions;

    constructor(model: M, options: CRUDRouterOptions = {}) {
        this.Model = model;
        this.options = options;
    }

    /** Whether a deletion moves the document to the trash (see softDelete). */
    public get softDeletes(): boolean {
        return isSoftDeletable(this.Model.schema);
    }

    /**
     * Returns the CRUD handlers bound to this router, documented for the OpenAPI
     * generator (request and response schemas come from the Mongoose model).
     */
    public handlers() {
        const bind = (operation: CrudOperation, fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) =>
            describe(fn.bind(this), { crud: { operation, model: this.Model } });

        return {
            all: bind("list", this.all),
            get: bind("get", this.get),
            create: bind("create", this.create),
            update: bind("update", this.update),
            remove: bind("remove", this.remove),
            schema: bind("schema", this.schema),
            history: bind("history", this.history),
            restore: bind("restore", this.restore),
            trash: bind("trash", this.trash),
            untrash: bind("untrash", this.untrash),
            purge: bind("purge", this.purge),
        };
    }

    /**
     * Top-level fields a client may change: everything but the technical fields
     * and the ones declared `readOnly` in the Mongoose schema.
     */
    protected editablePaths(): string[] {
        const paths: string[] = [];
        this.Model.schema.eachPath((path: string, type: any) => {
            const root = path.split(".")[0];
            if (root === "_id" || root === "__v" || type.options?.readOnly === true) return;
            if (!paths.includes(root)) paths.push(root);
        });
        return paths;
    }

    /**
     * Applies a (partial) configuration to a document. `null` removes an optional
     * field; unknown, technical and read-only fields are ignored. With `replace`,
     * the editable fields missing from `values` are removed too.
     */
    protected applyConfiguration(item: any, values: Record<string, any>, replace: boolean = false): void {
        const secrets = secretPathsOf(this.Model.schema);
        for (const path of this.editablePaths()) {
            // A secret sent back masked, as the API gave it: unchanged.
            if (secrets.includes(path) && values[path] === SECRET_MASK) continue;
            if (Object.prototype.hasOwnProperty.call(values, path)) {
                item.set(path, values[path] === null ? undefined : values[path]);
            } else if (replace) {
                // A field added since that configuration was saved: its default value.
                const fallback = (this.Model.schema.path(path) as any)?.options?.default;
                item.set(path, fallback === undefined ? undefined : typeof fallback === "function" ? fallback() : fallback);
            }
        }
    }

    /** JSON schema of the resource, used by the app to build its edition form. */
    public async schema(req: Request, res: Response, next: NextFunction): Promise<any> {
        return res.status(200).send(mongooseSchemaToJson(this.Model.schema));
    }

    /** Previous configurations of a resource, most recent first. */
    public async history(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            const item = await this.Model.findById(req.params.id);
            if (!item) {
                return notFound(res);
            }

            const versions = await ConfigurationHistory.list(this.Model, req.params.id as string);
            return res.status(200).send(versions.map((version) => ({
                _id: version._id,
                createdAt: version.createdAt,
                data: maskSecrets(this.Model.schema, version.data ?? {}),
            })));
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire l’historique de la configuration.", this.Model.schema);
        }
    }

    /**
     * Restores a previous configuration. The current one is saved in the history
     * beforehand, so a restoration can itself be undone.
     */
    public async restore(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            if (!_.isNil(ObjectIdVerifier(["id", "versionId"], req, res, next))) return;

            const id = req.params.id as string;
            const item = await this.Model.findById(id);
            const version = item ? await ConfigurationHistory.find(this.Model, id, req.params.versionId as string) : null;
            if (!item || !version) {
                return notFound(res);
            }

            const previous = ConfigurationHistory.snapshotOf(item);
            this.applyConfiguration(item, version.data, true);

            if (!sameConfiguration(previous, ConfigurationHistory.snapshotOf(item))) {
                await item.save();
                await ConfigurationHistory.record(this.Model, id, previous);
            }

            return res.status(200).send(item);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de restaurer cette configuration.", this.Model.schema);
        }
    }

    public async all(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const items = await this.Model.find()
                .maxTimeMS(5000);
            return res.status(200).send(items);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire la liste.", this.Model.schema);
        }
    }

    public async get(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            const item = await this.Model.findById(req.params.id);

            if (item) {
                return res.status(200).send(item);
            }

            return notFound(res);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire cet élément.", this.Model.schema);
        }
    }

    public async create(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const item = await this.Model.create(req.body);

            return res.status(201).send(item);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de créer cet élément.", this.Model.schema);
        }
    }

    public async update (req: Request, res: Response, next: NextFunction): Promise<any> {
        let item: MongooseModel<any> | any = null;
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            item = await this.Model.findById(req.params.id);

            if (!item) {
                return notFound(res);
            }
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire cet élément.", this.Model.schema);
        }

        try {
            const previous = ConfigurationHistory.snapshotOf(item);
            this.applyConfiguration(item, req.body ?? {});

            if (sameConfiguration(previous, ConfigurationHistory.snapshotOf(item))) {
                return res.status(200).send(item);
            }

            await item.save();

            // Keep the configuration as it was before this update, to be able to restore it.
            await ConfigurationHistory.record(this.Model, req.params.id as string, previous);

            return res.status(200).send(item);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible d’enregistrer les modifications.", this.Model.schema);
        }
    }

    public async remove (req: Request, res: Response, next: NextFunction): Promise<any> {
        let item: MongooseModel<any> | any = null;
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            item = await this.Model.findById(req.params.id);

            if (!item) {
                return notFound(res);
            }
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire cet élément.", this.Model.schema);
        }

        try {
            if (!item) {
                return notFound(res);
            }
            if (this.softDeletes) {
                // To the trash: its configuration and its history are kept, to restore it.
                item.set(DELETED_AT, new Date());
                await item.save({ validateBeforeSave: false });
                return res.status(200).send(item);
            }
            await item.deleteOne();
            await ConfigurationHistory.clear(this.Model, req.params.id as string);
            return res.sendStatus(200);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de supprimer cet élément.", this.Model.schema);
        }
    };

    /** The documents in the trash, most recently deleted first. */
    public async trash(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const items = await this.Model.find({ ...(this.options.scope?.(req) ?? {}), ...IN_TRASH })
                .sort({ [DELETED_AT]: -1 })
                .maxTimeMS(5000);
            return res.status(200).send(items);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de lire la corbeille.", this.Model.schema);
        }
    }

    private async findInTrash(req: Request, res: Response, next: NextFunction): Promise<any | null> {
        if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return null;
        const item = await this.Model.findOne({ _id: req.params.id, ...(this.options.scope?.(req) ?? {}), ...IN_TRASH });
        if (!item) {
            notFound(res, "Cet élément n’est pas dans la corbeille.");
            return null;
        }
        return item;
    }

    /** Takes a document out of the trash, as it was. */
    public async untrash(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const item = await this.findInTrash(req, res, next);
            if (!item) return;
            item.set(DELETED_AT, null);
            await item.save({ validateBeforeSave: false });
            return res.status(200).send(item);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de restaurer cet élément.", this.Model.schema);
        }
    }

    /** Deletes for good a document of the trash, and its configuration history. */
    public async purge(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            const item = await this.findInTrash(req, res, next);
            if (!item) return;
            await item.deleteOne();
            await ConfigurationHistory.clear(this.Model, req.params.id as string);
            await this.options.onPurged?.(item);
            return res.sendStatus(200);
        } catch (e: any) {
            return sendError(res, this.Model.modelName, e, "Impossible de supprimer définitivement cet élément.", this.Model.schema);
        }
    }
}

/** The trash routes, for the routers of the models that use soft deletion. Before `/:id`. */
const addTrashRoutes = (crudRouter: CRUDRouter<any>, router: Router) => {
    if (!crudRouter.softDeletes) return router;
    const handlers = crudRouter.handlers();
    router.get('/trash', handlers.trash);
    router.post('/trash/:id/restore', handlers.untrash);
    router.delete('/trash/:id', handlers.purge);
    return router;
};

const createRouter = (crudRouter: CRUDRouter<typeof MongooseModel>, router: Router = express.Router()) => {
    const handlers = crudRouter.handlers();
    // Registered first, so that `/schema` is not taken for an `:id`.
    router.get('/schema', handlers.schema);
    addTrashRoutes(crudRouter, router);
    router.get('/', handlers.all);
    router.get('/:id', handlers.get);
    router.post('/', handlers.create);
    router.put('/:id', handlers.update);
    router.delete('/:id', handlers.remove);
    router.get('/:id/history', handlers.history);
    router.post('/:id/history/:versionId/restore', handlers.restore);

    return router;
};

export default { CRUDRouter, createRouter, addTrashRoutes };
