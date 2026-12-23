import { useCallback, useEffect, useState } from "react";

import ApiClient from "../api-client";
import { onResourceUpdated } from "../ui/resource-editor/resourceEvents";
import { Schedule } from "./ScheduleWizard";

/** The schedules, reloaded when one of them (or another resource) is changed. */
export function useSchedules() {
    const [schedules, setSchedules] = useState<Schedule[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);

    const load = useCallback(async () => {
        try {
            const { data } = await ApiClient.getInstance().get("/schedule");
            setSchedules(Array.isArray(data) ? data : []);
            setFailed(false);
        } catch {
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
        return onResourceUpdated(() => { load(); });
    }, [load]);

    return { schedules, setSchedules, loading, failed, reload: load };
}
