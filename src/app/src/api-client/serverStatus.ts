/**
 * Whether the Helix server answers. Set by the API client: a request without
 * any answer (network error, server stopped) makes it unreachable, any answer
 * (even an error) makes it reachable again.
 */
type Listener = (reachable: boolean) => void;

let reachable = true;
const listeners = new Set<Listener>();

export function setServerReachable(value: boolean) {
    if (value === reachable) return;
    reachable = value;
    listeners.forEach((listener) => listener(value));
}

export const isServerReachable = () => reachable;

export function onServerStatus(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
