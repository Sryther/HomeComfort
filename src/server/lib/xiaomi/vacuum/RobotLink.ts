import { log } from "../../logger";
import { CloudDevice } from "../cloud/XiaomiCloud";
import { cloud, cloudDevices, signedIn } from "../cloud/session";
import { MiioClient, MiioError, MiioTimeoutError, MiioTokenError } from "../miio/MiioClient";

/** What the drivers need: send a miIO command, get its result. */
export interface MiioTransport {
    /** Id of the device (its "did" in the Xiaomi cloud), once known. */
    readonly id?: string;
    call<T = any>(method: string, params?: unknown): Promise<T>;
}

/** Saves a token taken from the Xiaomi account (robot id, new token). */
export type TokenListener = (robotId: string, token: string) => Promise<void>;

let tokenListener: TokenListener | undefined;

/** Who saves the tokens renewed from the Xiaomi account (the API, which owns the robots). */
export function onTokenRenewed(listener: TokenListener) {
    tokenListener = listener;
}

const SCOPE = "VACUUM";
/** Through the cloud, how often the local network is tried again (in the background). */
const PROBE_MS = 60 * 1000;
const isToken = (token?: string): token is string => !!token && /^[0-9a-f]{32}$/i.test(token);

/**
 * The link to a robot: on the local network (miIO), and through the Xiaomi
 * cloud when Helix is signed in to the account:
 * - the robot ignores the commands (MiioTokenError): its token changed (reset,
 *   paired again); the new one is taken from the account, saved, and the
 *   command sent again locally;
 * - the robot does not answer on the local network (MiioTimeoutError): the
 *   command goes through the cloud, which reaches the robot wherever it is.
 * Without a session, the local errors are given as they are.
 */
export class RobotLink implements MiioTransport {
    private did?: string;
    /** The robot did not answer locally: the commands go through the cloud until it does again. */
    private throughCloud = false;
    private probeAt = 0;

    constructor(private local: MiioClient, private readonly robotId: string, private token: string, private readonly ip: string) {}

    get id(): string | undefined {
        return this.local.id ?? this.did;
    }

    async call<T = any>(method: string, params: unknown = []): Promise<T> {
        if (this.throughCloud) {
            const device = await this.cloudDevice(false).catch(() => undefined);
            if (device) {
                this.probe();
                return this.viaCloud<T>(device, method, params);
            }
            this.throughCloud = false;
        }
        try {
            return await this.local.call<T>(method, params);
        } catch (error) {
            if (!(error instanceof MiioTimeoutError || error instanceof MiioTokenError)) throw error;
            const device = await this.cloudDevice(error instanceof MiioTokenError).catch(() => undefined);
            if (!device) throw error;

            // A new token in the account: saved, then the robot is asked again on the local network.
            if (error instanceof MiioTokenError && isToken(device.token) && device.token.toLowerCase() !== this.token.toLowerCase()) {
                log.info(SCOPE, `${this.ip}: new token taken from the Xiaomi account`);
                this.token = device.token;
                this.local = new MiioClient(this.ip, device.token);
                await tokenListener?.(this.robotId, device.token).catch((e: any) => log.warn(SCOPE, `The new token could not be saved: ${e?.message ?? e}`));
                try {
                    return await this.local.call<T>(method, params);
                } catch (again) {
                    if (!(again instanceof MiioTimeoutError || again instanceof MiioTokenError)) throw again;
                }
            }

            log.info(SCOPE, `${this.ip}: no answer on the local network, through the Xiaomi cloud (${method})`);
            this.throughCloud = true;
            this.probeAt = Date.now() + PROBE_MS;
            return this.viaCloud<T>(device, method, params);
        }
    }

    /** Every minute, without making anyone wait: is the robot back on the local network? */
    private probe() {
        if (Date.now() < this.probeAt) return;
        this.probeAt = Date.now() + PROBE_MS;
        this.local.call("miIO.info").then(() => {
            this.throughCloud = false;
            log.info(SCOPE, `${this.ip}: answers again on the local network`);
        }, () => undefined);
    }

    /** The robot in the Xiaomi account: by its id, else its token, else its address. */
    private async cloudDevice(refresh: boolean): Promise<CloudDevice | undefined> {
        if (!(await signedIn())) return undefined;
        const devices = await cloudDevices(refresh);
        const did = this.id;
        const device = (did && devices.find((d) => d.did === did))
            || devices.find((d) => isToken(d.token) && d.token.toLowerCase() === this.token.toLowerCase())
            || devices.find((d) => d.localip === this.ip);
        if (device) this.did = device.did;
        return device || undefined;
    }

    private viaCloud<T>(device: CloudDevice, method: string, params: unknown): Promise<T> {
        return cloudCall<T>(device, method, params);
    }
}

/**
 * A miIO command sent through the Xiaomi cloud: the MIoT properties and
 * actions with their own API, the other commands as a remote call.
 */
export async function cloudCall<T = any>(device: CloudDevice, method: string, params: unknown): Promise<T> {
    const client = cloud();
    const checked = (answer: any) => {
        if (!answer || answer.code !== 0) throw new MiioError(Number(answer?.code ?? -1), String(answer?.message ?? "error of the Xiaomi cloud"), method);
        return answer.result;
    };
    const list = Array.isArray(params) ? params : [];

    switch (method) {
        case "get_properties":
        case "set_properties": {
            const result = checked(await client.request(device.country, method === "get_properties" ? "/miotspec/prop/get" : "/miotspec/prop/set", {
                params: list.map((p: any) => ({ did: device.did, siid: p.siid, piid: p.piid, ...(method === "set_properties" ? { value: p.value } : {}) })),
            }));
            // The same labels ("did") as asked, as the robot would answer.
            return (Array.isArray(result) ? result : []).map((r: any) => ({
                ...r, did: list.find((p: any) => p.siid === r.siid && p.piid === r.piid)?.did ?? r.did,
            })) as T;
        }
        case "action": {
            const p = (params ?? {}) as any;
            return checked(await client.request(device.country, "/miotspec/action", {
                params: { did: device.did, siid: p.siid, aiid: p.aiid, in: p.in ?? [] },
            })) as T;
        }
        case "miIO.info":
            // What the account knows of the device.
            return { model: device.model, mac: device.mac, ap: device.ssid ? { ssid: device.ssid } : undefined, netif: device.localip ? { localIp: device.localip } : undefined, through: "cloud" } as T;
        default:
            return checked(await client.request(device.country, `/home/rpc/${device.did}`, {
                method, params, id: Math.floor(Math.random() * 100000) + 1,
            })) as T;
    }
}
