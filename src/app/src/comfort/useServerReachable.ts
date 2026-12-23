import { useEffect, useState } from "react";

import { isServerReachable, onServerStatus } from "../api-client/serverStatus";

/** Whether the Helix server answers, updated as it changes. */
export function useServerReachable(): boolean {
    const [reachable, setReachable] = useState(isServerReachable());
    useEffect(() => onServerStatus(setReachable), []);
    return reachable;
}
