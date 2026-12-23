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
