import { Document, model, Schema } from "mongoose";

/**
 * A previous configuration of a resource (device, scene…), saved before each
 * update so that it can be restored. Only the most recent versions are kept
 * (see `lib/api/ConfigurationHistory.ts`).
 */
export interface ConfigurationVersionDocument extends Document {
    /** Model name of the resource (e.g. `Endpoint`). */
    resourceType: string;
    /** Identifier of the resource. */
    resourceId: string;
    /** The configuration as it was before the update. */
    data: Record<string, any>;
    createdAt: Date;
}

const ConfigurationVersionSchema = new Schema<ConfigurationVersionDocument>({
    resourceType: {
        type: String,
        required: true
    },
    resourceId: {
        type: String,
        required: true
    },
    data: {
        type: Object,
        required: true
    },
    createdAt: {
        type: Date,
        required: true,
        default: () => new Date()
    }
}, { minimize: false });

ConfigurationVersionSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

const ConfigurationVersion = model<ConfigurationVersionDocument>("ConfigurationVersion", ConfigurationVersionSchema);

export default ConfigurationVersion;
