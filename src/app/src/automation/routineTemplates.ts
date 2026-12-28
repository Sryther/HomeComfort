import { HomeDevice } from "../home/homeDevices";
import { Action, ChoiceExtras, deviceChoices } from "./actions";

/**
 * Ready-made routines, filled with the devices of the house: each one picks,
 * for the devices it is about, the action that fits. Everything can be
 * changed before saving.
 */
export interface RoutineTemplate {
    key: string;
    name: string;
    description: string;
    build: (devices: HomeDevice[], extras: ChoiceExtras) => Action[];
}

/** The action `suffix` of the device ("on", "off", "down"…), with its value. */
function pick(device: HomeDevice, suffix: string, extras: ChoiceExtras, value?: number): Action | null {
    const choice = deviceChoices(device, extras).find((c) => c.key === `${device.kind}:${device.id}:${suffix}`);
    return choice ? choice.build(value ?? choice.parameter?.initial) : null;
}

const all = (devices: HomeDevice[], kind: HomeDevice["kind"]) => devices.filter((d) => d.kind === kind);

/** The devices of `kind` in the rooms of `anchors`; all of them when none is there. */
function sameRooms(devices: HomeDevice[], kind: HomeDevice["kind"], anchors: HomeDevice[]): HomeDevice[] {
    const rooms = new Set(anchors.map((d) => d.room).filter(Boolean));
    const ofKind = all(devices, kind);
    const there = ofKind.filter((d) => rooms.has(d.room));
    return there.length ? there : ofKind;
}

const defined = (actions: Array<Action | null>): Action[] => actions.filter((a): a is Action => a !== null);

export const ROUTINE_TEMPLATES: RoutineTemplate[] = [
    {
        key: "cinema",
        name: "Cinéma",
        description: "Descend la toile, allume le vidéoprojecteur sur sa première entrée et éteint les lumières de la pièce.",
        build: (devices, extras) => {
            const projectors = all(devices, "projector");
            // The screens of the projectors' room (all of them when none is there), then the lights of those rooms.
            const screens = projectors.length ? sameRooms(devices, "screen", projectors) : all(devices, "screen");
            const anchors = [...projectors, ...screens];
            if (anchors.length === 0) return [];
            const firstInput = (p: HomeDevice) => extras.projectorInputs?.[p.data?.projectorModel]?.[0];
            return defined([
                ...screens.map((d) => pick(d, "down", extras)),
                ...projectors.flatMap((d) => [pick(d, "on", extras), firstInput(d) ? pick(d, `source-${firstInput(d)!.code}`, extras) : null]),
                ...sameRooms(devices, "light", anchors).map((d) => pick(d, "off", extras)),
            ]);
        },
    },
    {
        key: "leaving",
        name: "Je pars",
        description: "Éteint les lumières, la climatisation et le vidéoprojecteur, et lance le robot aspirateur.",
        build: (devices, extras) => defined([
            ...all(devices, "light").map((d) => pick(d, "off", extras)),
            ...all(devices, "air").map((d) => pick(d, "off", extras)),
            ...all(devices, "projector").map((d) => pick(d, "off", extras)),
            ...all(devices, "vacuum").map((d) => pick(d, "start", extras)),
        ]),
    },
    {
        key: "home",
        name: "Je rentre",
        description: "Renvoie le robot à sa base, met la climatisation à 21 °C et allume les lumières.",
        build: (devices, extras) => defined([
            ...all(devices, "vacuum").map((d) => pick(d, "dock", extras)),
            ...all(devices, "air").map((d) => pick(d, "temperature", extras, 21)),
            ...all(devices, "light").map((d) => pick(d, "brightness", extras, 80)),
        ]),
    },
    {
        key: "night",
        name: "Bonne nuit",
        description: "Éteint les lumières et le vidéoprojecteur, remonte la toile et règle la climatisation à 19 °C.",
        build: (devices, extras) => defined([
            ...all(devices, "light").map((d) => pick(d, "off", extras)),
            ...all(devices, "projector").map((d) => pick(d, "off", extras)),
            ...all(devices, "screen").map((d) => pick(d, "up", extras)),
            ...all(devices, "air").map((d) => pick(d, "temperature", extras, 19)),
        ]),
    },
];
