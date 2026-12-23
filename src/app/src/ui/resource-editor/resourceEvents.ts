/**
 * Notifies the lists of resources that one of them changed (e.g. renamed in the
 * editor), so that they reload it.
 */
const EVENT = "helix:resource-updated";

export interface ResourceUpdate {
    /** Collection path of the resource under `/api`, e.g. `network/endpoints`. */
    path: string;
    id: string;
}

export function notifyResourceUpdated(update: ResourceUpdate): void {
    window.dispatchEvent(new CustomEvent<ResourceUpdate>(EVENT, { detail: update }));
}

/** Calls `listener` on each update; returns the function that stops listening. */
export function onResourceUpdated(listener: (update: ResourceUpdate) => void): () => void {
    const handler = (event: Event) => listener((event as CustomEvent<ResourceUpdate>).detail);
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
}
