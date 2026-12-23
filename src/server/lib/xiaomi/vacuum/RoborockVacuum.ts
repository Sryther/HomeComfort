import Models from "../models";
import { MiioClient } from "../miio/MiioClient";
import { FanSpeed, MapSource, VacuumAction, VacuumActivity, VacuumDriver, VacuumStatus } from "./types";

/**
 * The first Xiaomi and Roborock robots (rockrobo.vacuum.*, roborock.vacuum.*):
 * their own commands (get_status, app_start…), described on
 * https://github.com/marcelrv/XiaomiRobotVacuumProtocol.
 */

const STATES: { [code: number]: { activity: VacuumActivity; label: string; resumable?: boolean } } = {
    1: { activity: "other", label: "Démarrage" },
    2: { activity: "idle", label: "Débranché de sa base" },
    3: { activity: "idle", label: "À l’arrêt" },
    4: { activity: "other", label: "Pilotage à distance" },
    5: { activity: "cleaning", label: "Nettoyage" },
    6: { activity: "returning", label: "Retour à la base" },
    7: { activity: "other", label: "Pilotage manuel" },
    8: { activity: "charging", label: "En charge" },
    9: { activity: "error", label: "Problème de charge" },
    10: { activity: "paused", label: "En pause", resumable: true },
    11: { activity: "cleaning", label: "Nettoyage localisé" },
    12: { activity: "error", label: "En erreur" },
    13: { activity: "other", label: "Extinction" },
    14: { activity: "other", label: "Mise à jour" },
    15: { activity: "returning", label: "Arrivée sur la base" },
    16: { activity: "other", label: "Déplacement vers un point" },
    17: { activity: "cleaning", label: "Nettoyage d’une zone" },
    18: { activity: "cleaning", label: "Nettoyage d’une pièce" },
    100: { activity: "docked", label: "Chargé, sur sa base" },
};

const ERRORS: { [code: number]: string } = {
    1: "Laser bloqué", 2: "Pare-chocs coincé", 3: "Roues soulevées", 4: "Capteurs de vide sales",
    5: "Brosse principale bloquée", 6: "Brosse latérale bloquée", 7: "Roues bloquées", 8: "Robot coincé",
    9: "Bac à poussière absent", 10: "Filtre bouché", 11: "Champ magnétique détecté", 12: "Batterie faible",
    13: "Problème de charge", 14: "Problème de batterie", 15: "Capteurs de mur sales", 16: "Sol non plat",
    17: "Brosse latérale à remplacer", 18: "Problème de ventilateur", 21: "Laser bloqué",
    22: "Capteur de la base sale", 23: "Base introuvable", 24: "Zone interdite atteinte",
};

const SPEED_LABELS: { [name: string]: string } = {
    Gentle: "Doux", Soft: "Doux", Silent: "Silencieux", Quiet: "Silencieux", Balanced: "Standard",
    Standard: "Standard", Medium: "Moyen", Turbo: "Fort", Strong: "Fort", Max: "Max", "Max+": "Max +",
};

/** The fan speeds of a model (the defaults when it is not in the table). */
function speedsOf(model: string): FanSpeed[] {
    const table = Models as { [model: string]: any };
    const entry = table[model] ?? table.default;
    const speeds: Array<{ miLevel: number; name: string }> = (Array.isArray(entry) ? entry[entry.length - 1] : entry)?.speed ?? [];
    return speeds
        .filter((speed) => speed.miLevel > 0 && speed.name !== "Mop")
        .map((speed) => ({ value: speed.miLevel, label: SPEED_LABELS[speed.name] ?? speed.name }));
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class RoborockVacuum implements VacuumDriver {
    private readonly speeds: FanSpeed[];

    constructor(private readonly client: MiioClient, readonly model: string) {
        this.speeds = speedsOf(model);
    }

    fanSpeeds(): FanSpeed[] {
        return this.speeds;
    }

    async status(): Promise<VacuumStatus> {
        const [status] = await this.client.call<any[]>("get_status");
        const stateCode = Number(status?.state);
        const state = STATES[stateCode] ?? { activity: "other" as VacuumActivity, label: `État ${stateCode}` };
        const errorCode = Number(status?.error_code) || 0;
        return {
            model: this.model,
            activity: state.activity,
            label: state.label,
            stateCode,
            batteryLevel: typeof status?.battery === "number" ? status.battery : undefined,
            cleaning: state.activity === "cleaning" || status?.in_cleaning === 1 && state.activity !== "paused" && state.activity !== "returning",
            charging: state.activity === "charging" || state.activity === "docked",
            resumable: !!state.resumable,
            fanSpeed: typeof status?.fan_power === "number" ? status.fan_power : undefined,
            fanSpeeds: this.speeds,
            errorCode,
            errorLabel: errorCode ? ERRORS[errorCode] ?? `Erreur n° ${errorCode}` : undefined,
            // The robot gives cm² and seconds.
            cleanedArea: typeof status?.clean_area === "number" ? Math.round(status.clean_area / 10000) : undefined,
            cleaningTime: typeof status?.clean_time === "number" ? status.clean_time : undefined,
        };
    }

    async run(action: VacuumAction): Promise<void> {
        switch (action) {
            case "start": await this.client.call("app_start"); return;
            case "resume": await this.client.call("app_start"); return;
            case "pause": await this.client.call("app_pause"); return;
            case "stop": await this.client.call("app_stop"); return;
            case "locate": await this.client.call("find_me", [""]); return;
            case "dock":
                // These robots go back to their base only once stopped.
                await this.client.call("app_stop");
                await wait(1500);
                await this.client.call("app_charge");
                return;
        }
    }

    /** The robot uploads its map on request; it answers "retry" until it is ready. */
    async mapSource(): Promise<MapSource | undefined> {
        for (let attempt = 0; attempt < 4; attempt++) {
            const [name] = await this.client.call<string[]>("get_map_v1");
            if (name && name !== "retry") return { format: "roborock", objectName: name };
            await wait(1000);
        }
        return undefined;
    }

    async setFanSpeed(value: number): Promise<void> {
        await this.client.call("set_custom_mode", [value]);
    }
}
