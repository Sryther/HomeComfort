import { AxiosResponse } from "axios";

import ApiClient from "../index";

/** A previous configuration of a resource, as kept by the server (3 at most). */
export interface ConfigurationVersion {
    _id: string;
    /** When this configuration was replaced. */
    createdAt: string;
    data: Record<string, any>;
}

/**
 * Generic client for the resources edited with the resource editor. `path` is
 * the collection path of the resource under `/api`, e.g. `network/endpoints`.
 * Errors are not turned into notifications: the editor shows them itself.
 */
class ResourceApiClient {
    private static instance: ResourceApiClient;

    public static getInstance(): ResourceApiClient {
        if (!ResourceApiClient.instance) {
            ResourceApiClient.instance = new ResourceApiClient();
        }
        return ResourceApiClient.instance;
    }

    /** JSON schema of the resource type (fields, types, required fields, labels). */
    async getSchema(path: string): Promise<AxiosResponse> {
        return ApiClient.getInstance().get(`/${path}/schema`);
    }

    async get(path: string, id: string): Promise<AxiosResponse> {
        return ApiClient.getInstance().get(`/${path}/${id}`);
    }

    async update(path: string, id: string, data: Record<string, any>): Promise<AxiosResponse> {
        return ApiClient.getInstance().put(`/${path}/${id}`, data);
    }

    async history(path: string, id: string): Promise<AxiosResponse<ConfigurationVersion[]>> {
        return ApiClient.getInstance().get(`/${path}/${id}/history`);
    }

    async restore(path: string, id: string, versionId: string): Promise<AxiosResponse> {
        return ApiClient.getInstance().post(`/${path}/${id}/history/${versionId}/restore`);
    }
}

export default ResourceApiClient;
