import ApiClient from "../../api-client";

/**
 * Calls made by the device cards. They throw on failure without showing
 * anything: the cards say themselves what failed, naming the device.
 */
const api = () => ApiClient.getInstance();

export const airApi = {
    information: async (id: string) => (await api().get(`/air/daikin/${id}/information`)).data,
    setValues: (id: string, values: Record<string, unknown>) => api().post(`/air/daikin/${id}/set-values`, values),
    setLeds: (id: string, enabled: boolean) => api().post(`/air/daikin/${id}/leds`, { enabled }),
};

export const lightApi = {
    state: async (bridgeId: string, id: string) => (await api().get(`/light/hue/bridge/${bridgeId}/light/${id}/state`)).data,
    setState: (bridgeId: string, id: string, state: Record<string, unknown>) => api().post(`/light/hue/bridge/${bridgeId}/light/${id}/state`, state),
};

export const computerApi = {
    alive: async (id: string): Promise<boolean> => (await api().get(`/network/endpoints/${id}/alive`)).data === true,
    wake: (id: string) => api().post(`/network/endpoints/${id}/wake`),
};

export const screenApi = {
    up: (id: string) => api().post(`/projection-screen/lumene/${id}/up`),
    down: (id: string) => api().post(`/projection-screen/lumene/${id}/down`),
};

export const projectorApi = {
    /** "ON", "OFF" or "UNKNOWN". */
    state: async (id: string): Promise<string> => String((await api().get(`/video-projector/viewsonic/${id}/state`)).data),
    powerOn: (id: string) => api().post(`/video-projector/viewsonic/${id}/power-on`),
    powerOff: (id: string) => api().post(`/video-projector/viewsonic/${id}/power-off`),
};

export type VacuumAction = "start" | "pause" | "resume" | "stop" | "dock" | "locate" | "fanSpeed";

export const vacuumApi = {
    state: async (id: string) => (await api().get(`/cleaning/roborocks/devices/${id}/capabilities/state`)).data,
    /** Runs an action; answers the state of the robot afterwards. */
    control: async (id: string, action: VacuumAction, data?: number) =>
        (await api().post(`/cleaning/roborocks/devices/${id}/capabilities/control`, { action, data })).data,
};
