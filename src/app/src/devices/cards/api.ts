import ApiClient from "../../api-client";
import type { MapScene } from "./map/IsoMap";

/**
 * Calls made by the device cards. They throw on failure without showing
 * anything: the cards say themselves what failed, naming the device.
 */
const api = () => ApiClient.getInstance();

/** Electricity used by an air conditioner (kWh), as its Wi-Fi adapter counts it. */
export interface AirConsumption {
    unit: "kWh";
    /** The last 7 days, today last. */
    days: { date: string; kWh: number }[] | null;
    /** Minutes of operation today. */
    todayRuntime: number | null;
    hours: { today: { hour: number; heat: number; cool: number }[]; yesterday: { hour: number; heat: number; cool: number }[] } | null;
    months: { year: number; thisYear: number[]; previousYear: number[] } | null;
    readAt: string;
}

export const airApi = {
    information: async (id: string) => (await api().get(`/air/daikin/${id}/information`)).data,
    consumption: async (id: string): Promise<AirConsumption> => (await api().get(`/air/daikin/${id}/consumption`)).data,
    setValues: (id: string, values: Record<string, unknown>) => api().post(`/air/daikin/${id}/set-values`, values),
    setLeds: (id: string, enabled: boolean) => api().post(`/air/daikin/${id}/leds`, { enabled }),
    /** "Puissant" on (for `minutes`) or off; answers its state. */
    powerful: async (id: string, enabled: boolean, minutes?: number) => (await api().post(`/air/daikin/${id}/powerful`, { enabled, minutes })).data,
};

export const lightApi = {
    state: async (bridgeId: string, id: string) => (await api().get(`/light/hue/bridge/${bridgeId}/light/${id}/state`)).data,
    setState: (bridgeId: string, id: string, state: Record<string, unknown>) => api().post(`/light/hue/bridge/${bridgeId}/light/${id}/state`, state),
};

export const computerApi = {
    alive: async (id: string): Promise<boolean> => (await api().get(`/network/endpoints/${id}/alive`)).data === true,
    wake: (id: string) => api().post(`/network/endpoints/${id}/wake`),
    /** Through the shutdown service of the computer (GET /status, then POST /shutdown, by the server). */
    shutdown: (id: string) => api().post(`/network/endpoints/${id}/shutdown`),
};

/** Where the screen is, estimated by the server from the last command (the screen does not report it). */
export interface ScreenPosition {
    /** 0 rolled up, 100 all the way down; null when unknown. */
    position: number | null;
    moving: "down" | "up" | null;
    state: "up" | "down" | "partial" | "moving" | "unknown";
    /** Estimated end of the move. */
    until?: string;
    travelTime: number;
}

export const screenApi = {
    up: async (id: string): Promise<ScreenPosition> => (await api().post(`/projection-screen/lumene/${id}/up`)).data,
    down: async (id: string): Promise<ScreenPosition> => (await api().post(`/projection-screen/lumene/${id}/down`)).data,
    stop: async (id: string): Promise<ScreenPosition> => (await api().post(`/projection-screen/lumene/${id}/stop`)).data,
    position: async (id: string): Promise<ScreenPosition> => (await api().get(`/projection-screen/lumene/${id}/position`)).data,
};

export type ProjectorPower = "on" | "off" | "warming" | "cooling" | "error" | "unknown";

/** The state of a video projector, and what its model allows (GET …/information). */
export interface ProjectorInformation {
    brand: string;
    brandLabel: string;
    model: string;
    label: string;
    connection: "serial" | "network";
    capabilities: { detailedPower: boolean; sources: boolean; mute: boolean };
    transitionSeconds: number;
    power: ProjectorPower;
    source?: string | null;
    sources?: { code: string; label: string }[];
    muted?: boolean | null;
    lightSourceHours?: number | null;
    fault?: { code: string; label: string } | null;
    serialNumber?: string | null;
    readAt: string;
}

/** `path`: the API address of the brand (e.g. /video-projector/epson). */
export const projectorApi = {
    information: async (path: string, id: string): Promise<ProjectorInformation> => (await api().get(`${path}/${id}/information`)).data,
    powerOn: (path: string, id: string) => api().post(`${path}/${id}/power-on`),
    powerOff: (path: string, id: string) => api().post(`${path}/${id}/power-off`),
    setSource: (path: string, id: string, source: string) => api().post(`${path}/${id}/source`, { source }),
    setMute: (path: string, id: string, enabled: boolean) => api().post(`${path}/${id}/mute`, { enabled }),
};

export type VacuumAction = "start" | "pause" | "resume" | "stop" | "dock" | "locate" | "fanSpeed";

export const vacuumApi = {
    state: async (id: string) => (await api().get(`/cleaning/roborocks/devices/${id}/capabilities/state`)).data,
    /** Runs an action; answers the state of the robot afterwards. */
    control: async (id: string, action: VacuumAction, data?: number) =>
        (await api().post(`/cleaning/roborocks/devices/${id}/capabilities/control`, { action, data })).data,
    /** The current map, read through the Xiaomi account. */
    /** `live`: for the map shown while the robot cleans (the server gives the last one until the robot uploads another). */
    map: async (id: string, live = false): Promise<VacuumMap> =>
        (await api().get(`/cleaning/roborocks/devices/${id}/map`, { params: live ? { live: "true" } : undefined, timeout: 60000 })).data,
    /** Takes the token (and the address, if asked) of the robot from the Xiaomi account. */
    tokenFromCloud: async (id: string, did: string, updateAddress: boolean) =>
        (await api().post(`/cleaning/roborocks/devices/${id}/cloud-token`, { did, updateAddress })).data,
};

export interface VacuumMap {
    format: "image" | "roborock";
    updatedAt: string;
    /** PNG, base64 (format "image"). */
    image?: string;
    width?: number;
    height?: number;
    /** Positions in % of the image. */
    rooms?: Array<{ id: number; name: string; x: number; y: number }>;
    robot?: { x: number; y: number };
    charger?: { x: number; y: number };
    /** The map to draw (rooms, walls, path…). */
    scene?: MapScene;
}

export interface CloudVacuum {
    did: string;
    name: string;
    model: string;
    modelName?: string;
    ip?: string;
    online?: boolean;
    hasToken: boolean;
    supported: boolean;
}

export type QrLogin = { id: string; image: string; expiresAt: string };
export type QrStatus = "pending" | "connected" | "expired" | "failed";

/** The connection of Helix to the Xiaomi account. */
export interface XiaomiSessionInfo {
    connected: boolean;
    since?: string;
    /** Renewed by the server without the password. */
    renewable?: boolean;
    /** Kept, encrypted, between the restarts of the server (HELIX_SECRET set). */
    persistent?: boolean;
}

/**
 * Sign-in to the Xiaomi account: the identifiers only go through the Helix
 * server to Xiaomi and are never kept; the server keeps the session.
 */
export const xiaomiApi = {
    session: async (): Promise<XiaomiSessionInfo> => (await api().get("/xiaomi/cloud/session")).data,
    login: async (username: string, password: string) => (await api().post("/xiaomi/cloud/login", { username, password }, { timeout: 30000 })).data,
    loginWithCode: async (url: string, code: string) => (await api().post("/xiaomi/cloud/login/code", { url, code }, { timeout: 30000 })).data,
    startQr: async (): Promise<QrLogin> => (await api().post("/xiaomi/cloud/login/qr")).data,
    qrStatus: async (id: string): Promise<QrStatus> => (await api().get(`/xiaomi/cloud/login/qr/${id}`)).data.status,
    cancelQr: (id: string) => api().delete(`/xiaomi/cloud/login/qr/${id}`),
    logout: () => api().delete("/xiaomi/cloud/session"),
    vacuums: async (refresh = false): Promise<CloudVacuum[]> =>
        (await api().get("/xiaomi/cloud/devices", { params: { kind: "vacuum", ...(refresh ? { refresh: "true" } : {}) }, timeout: 60000 })).data,
};

/** The message of a failed call: the server's own, else `fallback`. */
export function errorMessage(error: any, fallback: string): string {
    const data = error?.response?.data;
    if (data && typeof data === "object" && typeof data.message === "string") return data.message;
    if (typeof data === "string" && data.length > 0 && data.length < 300 && !data.trimStart().startsWith("<")) return data;
    if (!error?.response) return "Le serveur Helix ne répond pas.";
    return fallback;
}
