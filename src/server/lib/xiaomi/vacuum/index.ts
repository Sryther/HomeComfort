import { MiioClient } from "../miio/MiioClient";
import { MiioTransport, RobotLink } from "./RobotLink";
import { MIOT_VACUUMS, MiotVacuum } from "./MiotVacuum";
import { RoborockVacuum } from "./RoborockVacuum";
import { VacuumDriver } from "./types";

export * from "./types";
export { MIOT_VACUUMS } from "./MiotVacuum";
export { onTokenRenewed } from "./RobotLink";
export type { MiioTransport } from "./RobotLink";

/** A robot that Helix does not know how to drive (yet). */
export class UnsupportedVacuumError extends Error {
    constructor(public readonly model: string) {
        super(`Unsupported robot model: ${model}`);
        this.name = "UnsupportedVacuumError";
    }
}

export interface VacuumConfig {
    ip?: string;
    token?: string;
    /** Model forced in the configuration; "default" (or nothing) means "ask the robot". */
    type?: string;
}

const isRoborockModel = (model: string) => /^(rockrobo|roborock)\.vacuum\./.test(model);

/** Models Helix can drive, for the configuration form. */
export const SUPPORTED_MODELS = (roborockModels: string[]) => ["default", ...Object.keys(MIOT_VACUUMS), ...roborockModels.filter((m) => m !== "default")];

/** The driver of a model. */
export function driverFor(client: MiioTransport, model: string): VacuumDriver {
    const miot = MIOT_VACUUMS[model];
    if (miot) return new MiotVacuum(client, model, miot);
    if (isRoborockModel(model)) return new RoborockVacuum(client, model);
    throw new UnsupportedVacuumError(model);
}

interface Connection { key: string; client: RobotLink; model?: Promise<string>; info?: any }

const connections = new Map<string, Connection>();

function connectionOf(id: string, config: VacuumConfig): Connection {
    if (!config.ip || !config.token) throw new Error("The robot needs an IP address and a token.");
    const key = `${config.ip}|${config.token}`;
    let connection = connections.get(id);
    if (!connection || connection.key !== key) {
        // On the local network, and through the Xiaomi cloud when needed (see RobotLink).
        connection = { key, client: new RobotLink(new MiioClient(config.ip, config.token), id, config.token, config.ip) };
        connections.set(id, connection);
    }
    return connection;
}

/** The answer of `miIO.info` (model, firmware, network…). */
export async function vacuumInfo(id: string, config: VacuumConfig): Promise<any> {
    const connection = connectionOf(id, config);
    connection.info = await connection.client.call("miIO.info");
    return connection.info;
}

/**
 * The driver of a robot. Its model is asked once (`miIO.info`), unless the
 * configuration forces one.
 */
export async function vacuumDriver(id: string, config: VacuumConfig): Promise<VacuumDriver> {
    const connection = connectionOf(id, config);
    const forced = config.type && config.type !== "default" ? config.type : undefined;
    if (forced) return driverFor(connection.client, forced);
    if (!connection.model) {
        connection.model = vacuumInfo(id, config).then((info) => String(info?.model ?? ""));
        connection.model.catch(() => { connection.model = undefined; });
    }
    return driverFor(connection.client, await connection.model);
}

/** The raw miIO link, for the commands Helix does not know. */
export function vacuumClient(id: string, config: VacuumConfig): MiioTransport {
    return connectionOf(id, config).client;
}
