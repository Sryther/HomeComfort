import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import ApiClient from "../api-client";

export interface RunResult {
    ok: boolean;
    message: string;
}

/**
 * Runs a routine. The server answers with the number of actions done and the
 * description of those that failed (older servers answer with no details).
 */
export async function runScene(scene: { _id: string; name: string }): Promise<RunResult> {
    try {
        const { data } = await ApiClient.getInstance().post(`/scene/${scene._id}`);
        const failed: string[] = Array.isArray(data?.failed) ? data.failed : [];
        if (failed.length > 0) {
            return { ok: false, message: `${scene.name} : ${failed.length} action${failed.length > 1 ? "s ont" : " a"} échoué (${failed.join(", ")}).` };
        }
        return { ok: true, message: `Routine « ${scene.name} » effectuée.` };
    } catch {
        return { ok: false, message: `La routine « ${scene.name} » n’a pas pu être lancée.` };
    }
}

export type RunState = "idle" | "running" | "done" | "failed";

/** Runs a routine and tells its state: running, then done or failed for a few seconds. */
export function useSceneRunner(scene: { _id: string; name: string }) {
    const [state, setState] = useState<RunState>("idle");
    const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(resetTimer.current), []);

    const run = useCallback(async () => {
        if (state === "running") return;
        setState("running");
        clearTimeout(resetTimer.current);
        const result = await runScene(scene);
        setState(result.ok ? "done" : "failed");
        if (result.ok) toast.success(result.message);
        else toast.error(result.message);
        resetTimer.current = setTimeout(() => setState("idle"), 4000);
    }, [scene, state]);

    return { state, run };
}
