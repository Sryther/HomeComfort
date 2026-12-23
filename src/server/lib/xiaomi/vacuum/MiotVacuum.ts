import { MiioClient } from "../miio/MiioClient";
import { FanSpeed, MapSource, VacuumAction, VacuumActivity, VacuumDriver, VacuumStatus } from "./types";

/**
 * Robots that speak MIoT: properties and actions numbered by service
 * (siid), property (piid) and action (aiid), read and run with the
 * `get_properties`, `set_properties` and `action` miIO commands. The numbers
 * of each model come from its MIoT specification (miot-spec.org).
 */

interface Prop { siid: number; piid: number }
interface Act { siid: number; aiid: number }

interface StateInfo { activity: VacuumActivity; label: string; resumable?: boolean }

export interface MiotVacuumSpec {
    name: string;
    props: {
        status: Prop;
        fault: Prop;
        battery: Prop;
        chargingState?: Prop;
        fanSpeed?: Prop;
        cleanedArea?: Prop;
        cleaningTime?: Prop;
    };
    actions: { [action in VacuumAction]?: Act };
    states: { [code: number]: StateInfo };
    fanSpeeds: FanSpeed[];
    faults?: { [code: number]: string };
    /** Name of the map file uploaded to the cloud ("name" or "name,key"), Dreame format. */
    mapObject?: Prop;
}

/**
 * Xiaomi Robot Vacuum X20 Max (xiaomi.vacuum.d109gl), specification
 * urn:miot-spec-v2:device:vacuum:0000A006:xiaomi-d109gl.
 */
const XIAOMI_D109GL: MiotVacuumSpec = {
    name: "Xiaomi Robot Vacuum X20 Max",
    props: {
        status: { siid: 2, piid: 2 },
        fault: { siid: 2, piid: 3 },
        cleanedArea: { siid: 2, piid: 6 },
        cleaningTime: { siid: 2, piid: 7 },
        fanSpeed: { siid: 2, piid: 9 },
        battery: { siid: 3, piid: 1 },
        chargingState: { siid: 3, piid: 2 },
    },
    actions: {
        start: { siid: 2, aiid: 1 },     // start-sweep
        stop: { siid: 2, aiid: 2 },      // stop-sweeping
        pause: { siid: 2, aiid: 7 },     // pause-sweeping
        resume: { siid: 2, aiid: 8 },    // continue-sweep
        dock: { siid: 3, aiid: 1 },      // start-charge
        locate: { siid: 6, aiid: 1 },    // identify
    },
    states: {
        1: { activity: "idle", label: "À l’arrêt" },
        2: { activity: "charging", label: "En charge" },
        3: { activity: "charging", label: "Se recharge avant de reprendre le nettoyage", resumable: true },
        4: { activity: "cleaning", label: "Aspiration" },
        5: { activity: "paused", label: "En pause", resumable: true },
        6: { activity: "returning", label: "Retour à la base" },
        7: { activity: "returning", label: "Retour à la base pour laver la serpillière" },
        8: { activity: "other", label: "Pilotage à distance" },
        9: { activity: "docked", label: "Chargé, sur sa base" },
        10: { activity: "cleaning", label: "Cartographie" },
        11: { activity: "other", label: "Mise à jour" },
        12: { activity: "other", label: "La station travaille" },
        13: { activity: "returning", label: "Retour à la base pour se recharger" },
        14: { activity: "other", label: "La station travaille" },
        15: { activity: "error", label: "En erreur" },
        16: { activity: "cleaning", label: "Aspiration et lavage" },
        17: { activity: "cleaning", label: "Lavage" },
        18: { activity: "paused", label: "Cartographie en pause", resumable: true },
        19: { activity: "paused", label: "Retour à la base interrompu" },
        20: { activity: "paused", label: "Lavage de la serpillière interrompu", resumable: true },
        21: { activity: "returning", label: "Retour à la base (cartographie)" },
    },
    fanSpeeds: [
        { value: 1, label: "Silencieux" },
        { value: 2, label: "Standard" },
        { value: 3, label: "Fort" },
        { value: 4, label: "Turbo" },
    ],
    faults: {
        210030: "Réservoir d’eau propre vide",
    },
    mapObject: { siid: 10, piid: 1 },    // vacuum-map:map-obj-name
};

export const MIOT_VACUUMS: { [model: string]: MiotVacuumSpec } = {
    "xiaomi.vacuum.d109gl": XIAOMI_D109GL,
};

interface PropertyResult { siid: number; piid: number; code: number; value?: unknown }

export class MiotVacuum implements VacuumDriver {
    constructor(private readonly client: MiioClient, readonly model: string, private readonly spec: MiotVacuumSpec) {}

    fanSpeeds(): FanSpeed[] {
        return this.spec.fanSpeeds;
    }

    async status(): Promise<VacuumStatus> {
        const entries = Object.entries(this.spec.props).filter(([, prop]) => prop) as Array<[string, Prop]>;
        const results = await this.client.call<PropertyResult[]>("get_properties",
            entries.map(([name, prop]) => ({ did: name, siid: prop.siid, piid: prop.piid })));
        const values: { [name: string]: any } = {};
        for (const [name, prop] of entries) {
            const result = results.find((r) => r.siid === prop.siid && r.piid === prop.piid);
            if (result && result.code === 0) values[name] = result.value;
        }

        const stateCode = typeof values.status === "number" ? values.status : undefined;
        const state: StateInfo = (stateCode !== undefined && this.spec.states[stateCode])
            || { activity: "other", label: stateCode !== undefined ? `État ${stateCode}` : "État inconnu" };
        const errorCode = Number(values.fault) || 0;
        const charging = state.activity === "charging" || values.chargingState === 1;

        return {
            model: this.model,
            modelName: this.spec.name,
            // A fault can also be a warning (water tank empty while docked): the state stays.
            activity: state.activity,
            label: state.label,
            stateCode,
            batteryLevel: typeof values.battery === "number" ? values.battery : undefined,
            cleaning: state.activity === "cleaning",
            charging,
            resumable: !!state.resumable,
            fanSpeed: typeof values.fanSpeed === "number" ? values.fanSpeed : undefined,
            fanSpeeds: this.spec.fanSpeeds,
            errorCode,
            errorLabel: errorCode ? this.spec.faults?.[errorCode] ?? `Erreur n° ${errorCode}` : undefined,
            cleanedArea: typeof values.cleanedArea === "number" ? values.cleanedArea : undefined,
            cleaningTime: typeof values.cleaningTime === "number" ? values.cleaningTime : undefined,
        };
    }

    async run(action: VacuumAction): Promise<void> {
        const act = this.spec.actions[action];
        if (!act) throw new Error(`Action not supported by ${this.model}: ${action}`);
        const result = await this.client.call<{ code?: number }>("action", { did: `call-${act.siid}-${act.aiid}`, siid: act.siid, aiid: act.aiid, in: [] });
        if (result && typeof result.code === "number" && result.code !== 0) {
            throw new Error(`${this.model} refused ${action} (code ${result.code})`);
        }
    }

    async mapSource(): Promise<MapSource | undefined> {
        const prop = this.spec.mapObject;
        if (!prop) return undefined;
        const [result] = await this.client.call<PropertyResult[]>("get_properties", [{ did: "map", siid: prop.siid, piid: prop.piid }]);
        const value = result?.code === 0 && typeof result.value === "string" ? result.value.trim() : "";
        if (!value) return undefined;
        const [objectName, key] = value.split(",");
        return { format: "dreame", objectName, ...(key ? { key } : {}) };
    }

    async setFanSpeed(value: number): Promise<void> {
        const prop = this.spec.props.fanSpeed;
        if (!prop) throw new Error(`Fan speed not supported by ${this.model}`);
        if (!this.spec.fanSpeeds.some((speed) => speed.value === value)) throw new Error(`Unknown fan speed: ${value}`);
        const [result] = await this.client.call<PropertyResult[]>("set_properties", [{ did: "fanSpeed", siid: prop.siid, piid: prop.piid, value }]);
        if (result && result.code !== 0) throw new Error(`${this.model} refused the fan speed ${value} (code ${result.code})`);
    }
}
