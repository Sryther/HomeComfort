import { Schema } from "mongoose";

/**
 * Soft deletion: a deleted device goes to the trash (`deletedAt` is set) and
 * can be restored. A schema that uses this plugin leaves the documents in the
 * trash out of every query (find, findOne, findById, count, update,
 * aggregate): the routes, the polling, the notifications and the discovery do
 * as if they did not exist, without changing their code.
 *
 * To reach them, name `deletedAt` in the filter: `IN_TRASH` for those in the
 * trash only, `withDeleted(filter)` for all of them.
 */

export const DELETED_AT = "deletedAt";

/** The documents in the trash. */
export const IN_TRASH = { [DELETED_AT]: { $ne: null } };

/** Stands for "in the trash or not" in a filter; removed before the query runs. */
const ANY = "__any__";

/** The filter, documents in the trash included. */
export const withDeleted = <T extends Record<string, unknown>>(filter: T = {} as T) => ({ ...filter, [DELETED_AT]: ANY });

/** Whether a schema uses soft deletion. */
export const isSoftDeletable = (schema: Schema) => schema.path(DELETED_AT) !== undefined;

const QUERIES = ["find", "findOne", "findOneAndUpdate", "countDocuments", "updateOne", "updateMany", "distinct"] as const;

export function softDelete(schema: Schema) {
    schema.add({
        [DELETED_AT]: {
            title: "Supprimé le",
            type: Date,
            default: null,
            readOnly: true,
            // Not a field of the configuration (form, history).
            hidden: true,
        },
    });
    schema.index({ [DELETED_AT]: 1 });

    schema.pre(QUERIES as any, function (this: any) {
        const filter = this.getFilter();
        if (filter[DELETED_AT] === ANY) {
            const { [DELETED_AT]: _any, ...rest } = filter;
            this.setQuery(rest);
        } else if (!(DELETED_AT in filter)) {
            this.where({ [DELETED_AT]: null });
        }
    });

    schema.pre("aggregate", function (this: any) {
        const first = this.pipeline()[0]?.$match;
        if (first && DELETED_AT in first) {
            if (first[DELETED_AT] === ANY) delete first[DELETED_AT];
            return;
        }
        this.pipeline().unshift({ $match: { [DELETED_AT]: null } });
    });
}
