import { HomeDevice, NO_ROOM_LABEL } from "../home/homeDevices";
import { modeLabel } from "../devices/cards/AirConditionerCard";
import { formatNumber } from "../devices/cards/format";

/** An action, as stored in a schedule or a routine: an API call. */
export interface Action {
    deviceType?: string;
    deviceId: string;
    description?: string;
    route: string;
    httpVerb?: string;
    args?: Record<string, any>;
    order?: number;
    _id?: string;
}

export interface Scene {
    _id: string;
    name: string;
    actions?: Action[];
}

/** A value asked for an action (a temperature, a brightness). */
export interface ActionParameter {
    label: string;
    unit: string;
    min: number;
    max: number;
    step: number;
    initial: number;
}

/** An action that can be picked in the schedule wizard. */
export interface ActionChoice {
    key: string;
    /** List heading: "Routines" or the room. */
    group: string;
    label: string;
    parameter?: ActionParameter;
    build: (value?: number) => Action;
}

const post = (deviceType: string, deviceId: string, route: string, args: Record<string, any> = {}, description = ""): Action =>
    ({ deviceType, deviceId, route, httpVerb: "POST", args, description });

/** What the devices' models give beyond their type (the inputs of a projector). */
export interface ChoiceExtras {
    /** Inputs by projector model ("EH-QS100W" → HDMI1, HDMI2). */
    projectorInputs?: Record<string, Array<{ code: string; label: string }>>;
}

/** The actions offered for a device, by type. */
export function deviceChoices(device: HomeDevice, extras: ChoiceExtras = {}): Array<Omit<ActionChoice, "group">> {
    const { id, name } = device;
    const key = (suffix: string) => `${device.kind}:${id}:${suffix}`;
    switch (device.kind) {
        case "air": {
            const route = `/api/air/daikin/${id}/set-values`;
            return [
                { key: key("on"), label: `Allumer ${name}`, build: () => post("DaikinAirConditioner", id, route, { power: true }, `Allumer ${name}`) },
                { key: key("off"), label: `Éteindre ${name}`, build: () => post("DaikinAirConditioner", id, route, { power: false }, `Éteindre ${name}`) },
                {
                    key: key("powerful"),
                    label: `Mode Puissant sur ${name}`,
                    parameter: { label: "Durée", unit: "min", min: 5, max: 60, step: 5, initial: 20 },
                    build: (value = 20) => post("DaikinAirConditioner", id, `/api/air/daikin/${id}/powerful`, { minutes: value }, `Mode Puissant sur ${name} pendant ${value} min`),
                },
                {
                    key: key("temperature"),
                    label: `Allumer ${name} à une température`,
                    parameter: { label: "Température", unit: "°C", min: 10, max: 32, step: 0.5, initial: 21 },
                    build: (value = 21) => post("DaikinAirConditioner", id, route, { power: true, targetTemperature: value }, `Allumer ${name} à ${formatNumber(value)} °C`),
                },
            ];
        }
        case "light": {
            const route = `/api/light/hue/bridge/${device.bridgeId}/light/${id}/state`;
            return [
                { key: key("on"), label: `Allumer ${name}`, build: () => post("HueLight", id, route, { power: "on" }, `Allumer ${name}`) },
                { key: key("off"), label: `Éteindre ${name}`, build: () => post("HueLight", id, route, { power: "off" }, `Éteindre ${name}`) },
                {
                    key: key("brightness"),
                    label: `Allumer ${name} à une luminosité`,
                    parameter: { label: "Luminosité", unit: "%", min: 1, max: 100, step: 1, initial: 50 },
                    build: (value = 50) => post("HueLight", id, route, { power: "on", brightness: value }, `Allumer ${name} à ${value} %`),
                },
            ];
        }
        case "computer":
            return [
                { key: key("wake"), label: `Allumer ${name}`, build: () => post("NetworkEndpoint", id, `/api/network/endpoints/${id}/wake`, {}, `Allumer ${name}`) },
                // Only once its shutdown service is set.
                ...(device.data?.shutdownPort ? [{ key: key("shutdown"), label: `Éteindre ${name}`, build: () => post("NetworkEndpoint", id, `/api/network/endpoints/${id}/shutdown`, {}, `Éteindre ${name}`) }] : []),
            ];
        case "screen":
            return [
                { key: key("down"), label: `Descendre ${name}`, build: () => post("ProjectionScreenLumene", id, `/api/projection-screen/lumene/${id}/down`, {}, `Descendre ${name}`) },
                { key: key("up"), label: `Monter ${name}`, build: () => post("ProjectionScreenLumene", id, `/api/projection-screen/lumene/${id}/up`, {}, `Monter ${name}`) },
            ];
        case "projector": {
            const path = device.path ?? "/video-projector/viewsonic";
            const brand = path.split("/").pop() ?? "viewsonic";
            const type = `VideoProjector${brand.charAt(0).toUpperCase()}${brand.slice(1)}`;
            const choices = [
                { key: key("on"), label: `Allumer ${name}`, build: () => post(type, id, `/api${path}/${id}/power-on`, {}, `Allumer ${name}`) },
                { key: key("off"), label: `Éteindre ${name}`, build: () => post(type, id, `/api${path}/${id}/power-off`, {}, `Éteindre ${name}`) },
            ];
            // The input, once it is on (the routine waits for the end of its warm-up).
            for (const input of extras.projectorInputs?.[device.data?.projectorModel] ?? []) {
                choices.push({
                    key: key(`source-${input.code}`),
                    label: `Passer ${name} sur ${input.label}`,
                    build: () => post(type, id, `/api${path}/${id}/source`, { source: input.code, waitUntilOn: true }, `Passer ${name} sur ${input.label}`),
                });
            }
            // The models driven over the network can also cut the picture.
            if (brand === "epson") {
                choices.push(
                    { key: key("mute"), label: `Couper l’image de ${name}`, build: () => post(type, id, `/api${path}/${id}/mute`, { enabled: true }, `Couper l’image de ${name}`) },
                    { key: key("unmute"), label: `Rétablir l’image de ${name}`, build: () => post(type, id, `/api${path}/${id}/mute`, { enabled: false }, `Rétablir l’image de ${name}`) },
                );
            }
            return choices;
        }
        case "vacuum": {
            const route = `/api/cleaning/roborocks/devices/${id}/capabilities/control`;
            return [
                { key: key("start"), label: `Lancer le nettoyage avec ${name}`, build: () => post("Roborock", id, route, { action: "start" }, `Lancer le nettoyage avec ${name}`) },
                { key: key("dock"), label: `Renvoyer ${name} à sa base`, build: () => post("Roborock", id, route, { action: "dock" }, `Renvoyer ${name} à sa base`) },
            ];
        }
    }
}

export const sceneRoute = (sceneId: string) => `/api/scene/${sceneId}`;

export const runSceneAction = (scene: Scene): Action =>
    post("scene", scene._id, sceneRoute(scene._id), {}, `Lancer la routine « ${scene.name} »`);

/** Every action offered in the wizard: the routines first, then the devices by room. */
export function actionChoices(devices: HomeDevice[], scenes: Scene[], extras: ChoiceExtras = {}): ActionChoice[] {
    const routines: ActionChoice[] = [...scenes]
        .sort((a, b) => a.name.localeCompare(b.name, "fr"))
        .map((scene) => ({ key: `scene:${scene._id}`, group: "Routines", label: `Lancer la routine « ${scene.name} »`, build: () => runSceneAction(scene) }));

    const byRoom = [...devices].sort((a, b) =>
        (a.room === "" ? 1 : 0) - (b.room === "" ? 1 : 0) || a.room.localeCompare(b.room, "fr") || a.name.localeCompare(b.name, "fr"));
    const deviceActions = byRoom.flatMap((device) => deviceChoices(device, extras).map((choice) => ({ ...choice, group: device.room || NO_ROOM_LABEL })));

    return [...routines, ...deviceActions];
}

/** Finds the choice an action was made from, with its value, to edit it. */
export function matchChoice(action: Action, choices: ActionChoice[]): { choice: ActionChoice; value?: number } | null {
    for (const choice of choices) {
        const built = choice.build(choice.parameter?.initial);
        if (built.route !== action.route || (built.httpVerb ?? "POST").toUpperCase() !== (action.httpVerb ?? "POST").toUpperCase()) continue;
        const args = action.args ?? {};
        const expected = built.args ?? {};
        // The argument that carries the value: the one that changes with it.
        const other = choice.parameter ? choice.build(choice.parameter.initial === choice.parameter.max ? choice.parameter.min : choice.parameter.max).args ?? {} : {};
        const parameterKey = choice.parameter ? Object.keys(expected).find((k) => expected[k] !== other[k]) : undefined;
        const sameArgs = Object.keys(expected).every((k) => k === parameterKey || expected[k] === args[k])
            && Object.keys(args).every((k) => k in expected);
        if (!sameArgs) continue;
        return { choice, value: parameterKey !== undefined ? Number(args[parameterKey]) : undefined };
    }
    return null;
}

const OBJECT_ID = /[0-9a-fA-F]{24}/g;

/** The device an action is about: the last identifier of its route that is a known device. */
export function findDevice(action: Action, devices: HomeDevice[]): HomeDevice | undefined {
    const ids = [...(action.route.match(OBJECT_ID) ?? []), action.deviceId].reverse();
    for (const id of ids) {
        const device = devices.find((d) => d.id === id);
        if (device) return device;
    }
    return undefined;
}

/** Whether an action is about a device of the trash (left out when the routine or the schedule runs). */
export function isAboutTrashedDevice(action: Action, devices: HomeDevice[], trashed: HomeDevice[]): boolean {
    return findDevice(action, devices) === undefined && findDevice(action, trashed) !== undefined;
}

/**
 * An action in a sentence, with the names of the devices and routines:
 * "Allumer Clim salon à 22 °C", "Lancer la routine « Cinéma »".
 */
export function describeAction(action: Action, devices: HomeDevice[], scenes: Scene[]): string {
    const route = action.route ?? "";
    const args = action.args ?? {};

    const scene = route.match(/\/scene\/([0-9a-fA-F]{24})\/?$/);
    if (scene) {
        const found = scenes.find((s) => s._id === scene[1]);
        return found ? `Lancer la routine « ${found.name} »` : "Lancer une routine supprimée";
    }

    const verb = (action.httpVerb ?? "POST").toUpperCase();
    if (/\/schedule(\/[0-9a-fA-F]{24})?\/?$/.test(route)) {
        if (verb === "POST") return "Créer un programme";
        if (verb === "PUT") return args.enabled === false ? "Mettre un programme en pause" : args.enabled === true && Object.keys(args).length === 1 ? "Réactiver un programme" : "Modifier un programme";
        if (verb === "DELETE") return "Supprimer un programme";
    }

    const device = findDevice(action, devices);
    const name = device?.name;
    if (name) {
        // Edition of the device itself (".../<id>" or ".../<id>/history/<version>/restore").
        if (verb === "PUT" && new RegExp(`/${device!.id}/?$`).test(route)) return `Modifier la configuration de ${name}`;
        if (/\/history\/[^/]+\/restore$/.test(route)) return `Restaurer une configuration de ${name}`;
        if (/\/trash\/[^/]+\/restore$/.test(route)) return `Restaurer ${name} depuis la corbeille`;
        if (verb === "DELETE" && /\/trash\/[^/]+$/.test(route)) return `Supprimer définitivement ${name}`;
        if (verb === "DELETE" && new RegExp(`/${device!.id}/?$`).test(route)) return `Mettre ${name} à la corbeille`;
        if (/\/air\/daikin\/[^/]+\/set-values$/.test(route)) {
            if (args.specialMode) {
                const labels: Record<string, string> = { POWERFUL: "le mode Puissant", ECONO: "le mode Éco", STREAMER: "la purification" };
                const label = labels[args.specialMode] ?? `le mode ${args.specialMode}`;
                return `${args.specialModeActive === false ? "Arrêter" : "Activer"} ${label} sur ${name}`;
            }
            if (args.power === false) return `Éteindre ${name}`;
            const parts: string[] = [];
            if (args.targetTemperature !== undefined) parts.push(`à ${formatNumber(args.targetTemperature)} °C`);
            if (args.mode) parts.push(`en mode ${modeLabel(args.mode).toLowerCase() || args.mode}`);
            if (args.power === true) return [`Allumer ${name}`, ...parts].join(" ");
            if (parts.length > 0) return `Régler ${name} ${parts.join(" ")}`;
        }
        if (/\/air\/daikin\/[^/]+\/leds$/.test(route)) return `${args.enabled ? "Allumer" : "Éteindre"} le voyant du module Wi-Fi de ${name}`;
        if (/\/air\/daikin\/[^/]+\/powerful$/.test(route)) {
            return args.enabled === false ? `Arrêter le mode Puissant de ${name}` : `Mode Puissant sur ${name} pendant ${args.minutes ?? 20}\u00a0min`;
        }
        if (/\/light\/hue\/.*\/state$/.test(route)) {
            const off = args.power === "off" || args.on === false;
            if (off) return `Éteindre ${name}`;
            if (args.brightness !== undefined) return `Allumer ${name} à ${args.brightness} %`;
            if (args.color) return `Changer la couleur de ${name}`;
            return `Allumer ${name}`;
        }
        if (/\/network\/endpoints\/[^/]+\/wake$/.test(route)) return `Allumer ${name}`;
        if (/\/network\/endpoints\/[^/]+\/shutdown$/.test(route)) return `Éteindre ${name}`;
        if (/\/lumene\/[^/]+\/down$/.test(route)) return `Descendre ${name}`;
        if (/\/lumene\/[^/]+\/up$/.test(route)) return `Monter ${name}`;
        if (/\/video-projector\/[^/]+\/[^/]+\/power-on$/.test(route)) return `Allumer ${name}`;
        if (/\/video-projector\/[^/]+\/[^/]+\/power-off$/.test(route)) return `Éteindre ${name}`;
        if (/\/video-projector\/[^/]+\/[^/]+\/mute$/.test(route)) return `${args.enabled === false ? "Rétablir" : "Couper"} l’image de ${name}`;
        if (/\/video-projector\/[^/]+\/[^/]+\/source$/.test(route)) return action.description || `Passer ${name} sur l’entrée ${args.source}`;
        if (/\/capabilities\/control$/.test(route)) {
            const sentences: Record<string, string> = {
                app_start: `Lancer le nettoyage avec ${name}`,
                app_pause: `Mettre ${name} en pause`,
                app_stop: `Arrêter ${name}`,
                app_charge: `Renvoyer ${name} à sa base`,
                start: `Lancer le nettoyage avec ${name}`,
                pause: `Mettre ${name} en pause`,
                resume: `Reprendre le nettoyage avec ${name}`,
                stop: `Arrêter ${name}`,
                dock: `Renvoyer ${name} à sa base`,
                locate: `Faire sonner ${name}`,
                fanSpeed: `Changer la puissance d’aspiration de ${name}`,
            };
            if (sentences[args.action]) return sentences[args.action];
        }
        if (action.description) return `${action.description} (${name})`;
    }

    // A device deleted for good: its name is no longer known.
    if (/\/trash\/[0-9a-fA-F]{24}\/restore$/.test(route)) return "Restaurer un équipement depuis la corbeille";
    if (verb === "DELETE" && /\/trash\/[0-9a-fA-F]{24}$/.test(route)) return "Supprimer définitivement un équipement";

    if (action.description) return action.description;
    return `${verb} ${route}`;
}
