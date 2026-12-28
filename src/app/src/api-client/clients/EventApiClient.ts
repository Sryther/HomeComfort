import ApiClient, { AbstractClient } from "../index";
import _ from "lodash";

/**
 * The EventApiClient class is a singleton client for interacting with the Event API.
 * It provides methods to retrieve event-related data by leveraging the API endpoints.
 * This class extends the AbstractClient, inheriting its error-handling and utility mechanisms.
 */
/** Filters of the history: the devices of a room, one device, a kind of action. */
export interface EventFilters {
    room?: string;
    device?: string;
    category?: string;
}

class EventApiClient extends AbstractClient {
    private static instance: EventApiClient;
    baseUrl = "/event";

    private constructor() {
        super();
    }

    /**
     * Retrieves the singleton instance of the EventApiClient class.
     * If an instance does not already exist, it creates a new one.
     *
     * @return {EventApiClient} The singleton instance of EventApiClient.
     */
    public static getInstance(): EventApiClient {
        if (_.isNil(EventApiClient.instance)) {
            EventApiClient.instance = new EventApiClient();
        }
        return EventApiClient.instance;
    }

    /**
     * Fetches the latest data entries from the API.
     *
     * @param {number} [limit=200] - The maximum number of entries to retrieve.
     * @return {Promise<any[]>} A promise that resolves to an array of the latest data entries.
     * @throws {Error} Throws an error if the data retrieval fails.
     */
    async latest(limit: number = 200, filters: EventFilters = {}): Promise<any[]> {
        try {
            const query = new URLSearchParams({ limit: String(limit) });
            for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
            return (await ApiClient.getInstance().get(`${this.baseUrl}/latest?${query}`)).data;
        } catch (error: any) {
            super.handleError(error, "Impossible de récupérer l'historique.");
            throw error;
        }
    }

    /** The kinds of action the history can be filtered by. */
    async categories(): Promise<Array<{ key: string; label: string }>> {
        return (await ApiClient.getInstance().get(`${this.baseUrl}/categories`)).data;
    }

    /**
     * Deletes every event (clears the history).
     *
     * @return {Promise<number>} The number of deleted events.
     */
    async clear(): Promise<number> {
        try {
            return (await ApiClient.getInstance().delete(this.baseUrl)).data.deleted;
        } catch (error: any) {
            super.handleError(error, "Impossible de vider l'historique.");
            throw error;
        }
    }
}

export default EventApiClient;
