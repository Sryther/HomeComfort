import { Model } from "mongoose";

import ConfigurationVersion, { ConfigurationVersionDocument } from "../../data/models/configuration-version/ConfigurationVersion";

/** Number of previous configurations kept for each resource. */
export const MAX_VERSIONS = 3;

/** Fields that are never part of a configuration. */
const TECHNICAL_FIELDS = ["_id", "__v", "deletedAt"];

/** Returns the configuration of a document: its fields, without the technical ones. */
export function snapshotOf(document: any): Record<string, any> {
    const data = document.toObject({ depopulate: true, versionKey: false, flattenMaps: true });
    for (const field of TECHNICAL_FIELDS) delete data[field];
    return data;
}

/** Saves a previous configuration of a resource and drops the oldest ones beyond `MAX_VERSIONS`. */
export async function record(model: Model<any>, resourceId: string, data: Record<string, any>): Promise<void> {
    await ConfigurationVersion.create({ resourceType: model.modelName, resourceId, data });

    const outdated = await ConfigurationVersion.find({ resourceType: model.modelName, resourceId })
        .sort({ createdAt: -1, _id: -1 })
        .skip(MAX_VERSIONS)
        .select("_id");

    if (outdated.length > 0) {
        await ConfigurationVersion.deleteMany({ _id: { $in: outdated.map((version) => version._id) } });
    }
}

/** Lists the previous configurations of a resource, most recent first. */
export async function list(model: Model<any>, resourceId: string): Promise<ConfigurationVersionDocument[]> {
    return ConfigurationVersion.find({ resourceType: model.modelName, resourceId })
        .sort({ createdAt: -1, _id: -1 })
        .limit(MAX_VERSIONS);
}

/** Finds one previous configuration of a resource. */
export async function find(model: Model<any>, resourceId: string, versionId: string): Promise<ConfigurationVersionDocument | null> {
    return ConfigurationVersion.findOne({ _id: versionId, resourceType: model.modelName, resourceId });
}

/** Forgets every previous configuration of a resource (when it is deleted). */
export async function clear(model: Model<any>, resourceId: string): Promise<void> {
    await ConfigurationVersion.deleteMany({ resourceType: model.modelName, resourceId });
}

export default { MAX_VERSIONS, snapshotOf, record, list, find, clear };
