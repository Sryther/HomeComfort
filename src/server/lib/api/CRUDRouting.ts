import * as express from "express";
import {Request, Response, NextFunction, Router} from "express";
import {Model as MongooseModel, Types} from "mongoose";
import _ from "lodash";
import ObjectIdVerifier from "./ObjectIdVerifier";
import ConfigurationHistory from "./ConfigurationHistory";
import { CrudOperation, describe, mongooseSchemaToJson } from "./openapi";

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

class CRUDRouter<M extends MongooseModel<any>> implements ICRUDRouting {
    Model: M;

    constructor(model: M) {
        this.Model = model;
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
        for (const path of this.editablePaths()) {
            if (Object.prototype.hasOwnProperty.call(values, path)) {
                item.set(path, values[path] === null ? undefined : values[path]);
            } else if (replace) {
                item.set(path, undefined);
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
                return res.sendStatus(404);
            }

            const versions = await ConfigurationHistory.list(this.Model, req.params.id as string);
            return res.status(200).send(versions.map((version) => ({
                _id: version._id,
                createdAt: version.createdAt,
                data: version.data,
            })));
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .history(${req.params.id})`);
            console.error(e);
            return res.status(500).send(e.message);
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
                return res.sendStatus(404);
            }

            const previous = ConfigurationHistory.snapshotOf(item);
            this.applyConfiguration(item, version.data, true);

            if (!sameConfiguration(previous, ConfigurationHistory.snapshotOf(item))) {
                await item.save();
                await ConfigurationHistory.record(this.Model, id, previous);
            }

            return res.status(200).send(item);
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .restore(${req.params.id}, ${req.params.versionId})`);
            console.error(e);
            return res.status(e.name === "ValidationError" ? 400 : 500).send(e.message);
        }
    }

    public async all(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            console.log(`[${this.Model.modelName}] before .find()`);
            const items = await this.Model.find()
                .maxTimeMS(5000);
            console.log(`[${this.Model.modelName}] after .find(), {count=${items.length}}`);
            return res.status(200).send(items);
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .find()`);
            console.error(e);
            return res.status(500).send(e.message);
        }
    }

    public async get(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            console.log(`[${this.Model.modelName}] before .findById(${req.params.id})`);
            const item = await this.Model.findById(req.params.id);
            console.log(`[${this.Model.modelName}] after .findById(${req.params.id})`);

            if (item) {
                return res.status(200).send(item);
            }

            return res.sendStatus(404);
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .findById(${req.params.id})`);
            console.error(e);
            return res.status(500).send(e.message);
        }
    }

    public async create(req: Request, res: Response, next: NextFunction): Promise<any> {
        try {
            console.log(`[${this.Model.modelName}] before .create()`);
            const item = await this.Model.create(req.body);
            console.log(`[${this.Model.modelName}] after .create()`);

            return res.status(201).send(item);
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .create()`);
            console.error(e);
            return res.status(500).send(e.message);
        }
    }

    public async update (req: Request, res: Response, next: NextFunction): Promise<any> {
        let item: MongooseModel<any> | any = null;
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            console.log(`[${this.Model.modelName}] before .findById(${req.params.id})`);
            item = await this.Model.findById(req.params.id);
            console.log(`[${this.Model.modelName}] after .findById(${req.params.id})`);

            if (!item) {
                return res.sendStatus(404);
            }
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .find()`);
            console.error(e);
            return res.status(500).send(e.message);
        }

        try {
            const previous = ConfigurationHistory.snapshotOf(item);
            this.applyConfiguration(item, req.body ?? {});

            if (sameConfiguration(previous, ConfigurationHistory.snapshotOf(item))) {
                return res.status(200).send(item);
            }

            console.log(`[${this.Model.modelName}] before .save()`);
            await item.save();
            console.log(`[${this.Model.modelName}] after .save()`);

            // Keep the configuration as it was before this update, to be able to restore it.
            await ConfigurationHistory.record(this.Model, req.params.id as string, previous);

            return res.status(200).send(item);
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .save()`);
            console.error(e);
            return res.status(e.name === "ValidationError" ? 400 : 500).send(e.message);
        }
    }

    public async remove (req: Request, res: Response, next: NextFunction): Promise<any> {
        let item: MongooseModel<any> | any = null;
        try {
            if (!_.isNil(ObjectIdVerifier(["id"], req, res, next))) return;

            console.log(`[${this.Model.modelName}] before .findById(${req.params.id})`);
            item = await this.Model.findById(req.params.id);
            console.log(`[${this.Model.modelName}] after .findById(${req.params.id})`);

            if (!item) {
                return res.sendStatus(404);
            }
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .find()`);
            console.error(e);
            return res.status(500).send(e.message);
        }

        try {
            if (item) {
                console.log(`[${this.Model.modelName}] before .deleteOne()`);
                await item.deleteOne();
                await ConfigurationHistory.clear(this.Model, req.params.id as string);
                console.log(`[${this.Model.modelName}] after .deleteOne()`);
                return res.sendStatus(200);
            } else {
                return res.sendStatus(404);
            }
        } catch (e: any) {
            console.error(`[${this.Model.modelName}] error .deleteOne()`);
            console.error(e);
            return res.status(500).send(e.message);
        }
    };
}

const createRouter = (crudRouter: CRUDRouter<typeof MongooseModel>, router: Router = express.Router()) => {
    const handlers = crudRouter.handlers();
    // Registered first, so that `/schema` is not taken for an `:id`.
    router.get('/schema', handlers.schema);
    router.get('/', handlers.all);
    router.get('/:id', handlers.get);
    router.post('/', handlers.create);
    router.put('/:id', handlers.update);
    router.delete('/:id', handlers.remove);
    router.get('/:id/history', handlers.history);
    router.post('/:id/history/:versionId/restore', handlers.restore);

    return router;
};

export default { CRUDRouter, createRouter };
