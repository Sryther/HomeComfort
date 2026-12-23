import { MiioTransport } from "./RobotLink";
import { CleaningMode, FanSpeed, MapSource, VacuumAction, VacuumActivity, VacuumDriver, VacuumStatus } from "./types";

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
        /** Last fault: some robots keep it after the fault is gone (see faultIds). */
        fault: Prop;
        /** Faults present now, as JSON (`{"fault":[0]}`): read first when the robot has it. */
        faultIds?: Prop;
        battery: Prop;
        chargingState?: Prop;
        fanSpeed?: Prop;
        /** Vacuum, mop, or both: used by the next start. */
        cleaningMode?: Prop;
        cleanedArea?: Prop;
        cleaningTime?: Prop;
    };
    actions: { [action in VacuumAction]?: Act };
    states: { [code: number]: StateInfo };
    fanSpeeds: FanSpeed[];
    /** With, for some, the action that starts in this mode. */
    cleaningModes?: Array<CleaningMode & { start?: Act }>;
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
        fault: { siid: 2, piid: 3 },     // latches the last code, never resets
        faultIds: { siid: 2, piid: 66 }, // fault-ids: the faults present now
        cleanedArea: { siid: 2, piid: 6 },
        cleaningTime: { siid: 2, piid: 7 },
        fanSpeed: { siid: 2, piid: 9 },
        cleaningMode: { siid: 2, piid: 4 }, // sweep-mop-type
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
    cleaningModes: [
        { value: 1, label: "Aspirer", start: { siid: 2, aiid: 4 } },                // start-only-sweep
        { value: 3, label: "Aspirer et laver", start: { siid: 2, aiid: 6 } },       // start-sweep-mop
        { value: 2, label: "Laver", start: { siid: 2, aiid: 5 } },                  // start-mop
        { value: 4, label: "Aspirer puis laver" },                                   // sweep-before-mopping, then start-sweep
    ],
    // Six-digit codes; none is documented by the MIoT specification. Taken from
    // the robot's own messages (Xiaomi Home) and from Home Assistant users.
    faults: {
        100001: "Capteur laser (LDS) : vérifiez qu’il n’est ni bloqué ni poussiéreux",
        100002: "Capteur de vide : essuyez les capteurs et posez le robot à plat",
        100003: "Pare-chocs coincé : tapotez-le pour le libérer",
        100005: "Brosse principale : retirez-la et nettoyez-la",
        100006: "Brosse latérale : enlevez les cheveux ou débris emmêlés",
        100008: "Roues dans le vide : le robot est soulevé ou sur un obstacle",
        100009: "Bac à poussière ou filtre mal installé",
        100010: "Le sac à poussière n’a pas été changé depuis longtemps",
        100015: "Support de serpillière tombé : remettez-le en place",
        100022: "Erreur interne : redémarrez le robot",
        100026: "Réservoir d’eau propre presque vide",
        100027: "Réservoir d’eau sale plein ou absent",
        100028: "Bac de la station : trop d’eau ou bouché",
        100031: "Communication avec la station perturbée (en général passager)",
        100034: "Détergent épuisé : remplissez le réservoir",
        100038: "Retour à la base impossible : le chemin est bloqué",
        210004: "Le robot est coincé",
        210005: "Destination inaccessible : chemin bloqué ou porte fermée",
        210009: "Retour à la base pour se recharger impossible",
        210030: "Réservoir d’eau propre presque vide",
        320002: "Erreur de brosse",
        320004: "Erreur de roue motrice",
        320013: "Support de serpillière bloqué",
    },
    mapObject: { siid: 10, piid: 1 },    // vacuum-map:map-obj-name
};

export const MIOT_VACUUMS: { [model: string]: MiotVacuumSpec } = {
    "xiaomi.vacuum.d109gl": XIAOMI_D109GL,
};

/**
 * The codes of a fault list: `{"fault":[100031]}`, `[100031]`, `"100031,210030"`
 * or a number; 0 means "no fault". Undefined when it cannot be read.
 */
export function parseFaultIds(value: unknown): number[] | undefined {
    let parsed: unknown = value;
    if (typeof value === "string") {
        const text = value.trim();
        if (text === "") return [];
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = text.split(/[,;\s]+/).map(Number);
        }
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) parsed = (parsed as { fault?: unknown }).fault;
    if (typeof parsed === "number") parsed = [parsed];
    if (!Array.isArray(parsed)) return undefined;
    const codes = parsed.map(Number);
    if (codes.some((code) => !Number.isFinite(code))) return undefined;
    return codes.filter((code) => code !== 0);
}

interface PropertyResult { siid: number; piid: number; code: number; value?: unknown }

export class MiotVacuum implements VacuumDriver {
    constructor(private readonly client: MiioTransport, readonly model: string, private readonly spec: MiotVacuumSpec) {}

    fanSpeeds(): FanSpeed[] {
        return this.spec.fanSpeeds;
    }

    cleaningModes(): CleaningMode[] {
        return (this.spec.cleaningModes ?? []).map(({ value, label }) => ({ value, label }));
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
        // The faults present now; the latched "fault" only when the robot has no list.
        const faults = parseFaultIds(values.faultIds) ?? (Number(values.fault) ? [Number(values.fault)] : []);
        const errorCode = faults[0] ?? 0;
        const faultLabel = (code: number) => this.spec.faults?.[code] ?? `Erreur n° ${code}`;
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
            ...(this.spec.cleaningModes ? {
                cleaningMode: typeof values.cleaningMode === "number" ? values.cleaningMode : undefined,
                cleaningModes: this.cleaningModes(),
            } : {}),
            errorCode,
            errorLabel: faults.length ? faults.map(faultLabel).join(" · ") : undefined,
            cleanedArea: typeof values.cleanedArea === "number" ? values.cleanedArea : undefined,
            cleaningTime: typeof values.cleaningTime === "number" ? values.cleaningTime : undefined,
        };
    }

    async run(action: VacuumAction, options: { cleaningMode?: number } = {}): Promise<void> {
        const act = this.spec.actions[action];
        if (!act) throw new Error(`Action not supported by ${this.model}: ${action}`);
        if (action === "start" && options.cleaningMode !== undefined) {
            const mode = this.spec.cleaningModes?.find((m) => m.value === options.cleaningMode);
            const prop = this.spec.props.cleaningMode;
            if (!mode || !prop) throw new Error(`Unknown cleaning mode for ${this.model}: ${options.cleaningMode}`);
            // The mode is kept by the robot (and shown in Xiaomi Home), then the start of this mode.
            const [set] = await this.client.call<PropertyResult[]>("set_properties", [{ did: "cleaningMode", siid: prop.siid, piid: prop.piid, value: mode.value }]);
            if (set && set.code !== 0) throw new Error(`${this.model} refused the cleaning mode ${mode.value} (code ${set.code})`);
            if (mode.start) {
                const result = await this.act(mode.start);
                if (result === 0) return;
                // Not known by this firmware: the usual start, in the mode just set.
            }
        }
        const code = await this.act(act);
        if (code !== 0) throw new Error(`${this.model} refused ${action} (code ${code})`);
    }

    /** Runs an action: its result code (0 when done). */
    private async act(act: Act): Promise<number> {
        const result = await this.client.call<{ code?: number }>("action", { did: `call-${act.siid}-${act.aiid}`, siid: act.siid, aiid: act.aiid, in: [] });
        return result && typeof result.code === "number" ? result.code : 0;
    }

    async mapSource(): Promise<MapSource | undefined> {
        const prop = this.spec.mapObject;
        if (!prop) return undefined;
        const [result] = await this.client.call<PropertyResult[]>("get_properties", [{ did: "map", siid: prop.siid, piid: prop.piid }]);
        const raw = result?.code === 0 && typeof result.value === "string" ? result.value.trim() : "";
        let value = raw;
        // Some robots wrap it: {"index": 0, "obj_name": "…"}.
        if (value.startsWith("{")) {
            try {
                value = String(JSON.parse(value).obj_name ?? "").trim();
            } catch { /* taken as it is */ }
        }
        if (!value) return undefined;
        const [objectName, key] = value.split(",");
        return { format: "dreame", objectName, ...(key ? { key } : {}), version: raw };
    }

    async setFanSpeed(value: number): Promise<void> {
        const prop = this.spec.props.fanSpeed;
        if (!prop) throw new Error(`Fan speed not supported by ${this.model}`);
        if (!this.spec.fanSpeeds.some((speed) => speed.value === value)) throw new Error(`Unknown fan speed: ${value}`);
        const [result] = await this.client.call<PropertyResult[]>("set_properties", [{ did: "fanSpeed", siid: prop.siid, piid: prop.piid, value }]);
        if (result && result.code !== 0) throw new Error(`${this.model} refused the fan speed ${value} (code ${result.code})`);
    }
}
