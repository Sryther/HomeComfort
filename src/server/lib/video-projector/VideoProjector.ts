import { HttpError } from "../api/errors";

/**
 * A video projector, whatever its brand: what Helix can ask of it. Each brand
 * gives its way of reaching the projectors (serial port, network…) in a class
 * of its own, and each model the details (commands, inputs) in a subclass:
 *
 *   VideoProjector
 *   ├── ViewSonicProjector (serial port)  └── ViewSonicPX800HD
 *   └── EpsonProjector (ESC/VP.net, IP)   └── EpsonEHQS100
 */

/** "warming" and "cooling": the projector is starting or stopping, and refuses most commands meanwhile. */
export type ProjectorPower = "on" | "off" | "warming" | "cooling" | "error" | "unknown";

export interface ProjectorSource {
    /** The code the projector knows the input by. */
    code: string;
    label: string;
}

/** What the card can offer for a model. */
export interface ProjectorCapabilities {
    /** Starting, stopping (warming up, cooling down) are told apart from on and off. */
    detailedPower: boolean;
    /** The input can be chosen. */
    sources: boolean;
    /** The picture (and sound) can be cut without turning the projector off. */
    mute: boolean;
}

export interface ProjectorModelInfo {
    /** Brand, as in the API addresses (`/video-projector/<brand>`). */
    brand: string;
    brandLabel: string;
    model: string;
    label: string;
    connection: "serial" | "network";
    capabilities: ProjectorCapabilities;
    /** About how long the projector takes to start or stop, in seconds. */
    transitionSeconds: number;
    /** The usual inputs of the model (routines offer them without asking the projector). */
    inputs?: ProjectorSource[];
}

export interface ProjectorInformation extends ProjectorModelInfo {
    power: ProjectorPower;
    /** The input shown (its code), when the model says it. */
    source?: string | null;
    /** The inputs that can be chosen. */
    sources?: ProjectorSource[];
    /** Picture cut. */
    muted?: boolean | null;
    /** Hours of the lamp or laser. */
    lightSourceHours?: number | null;
    /** The fault the projector reports, if any. */
    fault?: { code: string; label: string } | null;
    serialNumber?: string | null;
    readAt: string;
}

/** A command the model does not have. */
export class UnsupportedCommand extends HttpError {
    constructor(label: string, what: string) {
        super(400, `${label} ne permet pas ${what}.`);
    }
}

export abstract class VideoProjector {
    abstract readonly info: ProjectorModelInfo;

    /** `name`: the name given in Helix, for the messages. */
    protected constructor(readonly name: string) {}

    abstract powerOn(): Promise<void>;
    abstract powerOff(): Promise<void>;
    abstract information(): Promise<ProjectorInformation>;

    async setSource(_code: string, _options: { waitUntilOn?: boolean } = {}): Promise<void> {
        throw new UnsupportedCommand(this.info.label, "de choisir l’entrée");
    }

    async setMute(_muted: boolean): Promise<void> {
        throw new UnsupportedCommand(this.info.label, "de couper l’image");
    }

    /** The state of the first versions of the API: "ON", "OFF" or "UNKNOWN". */
    async simpleState(): Promise<"ON" | "OFF" | "UNKNOWN"> {
        const { power } = await this.information();
        if (power === "on" || power === "warming") return "ON";
        if (power === "off" || power === "cooling") return "OFF";
        return "UNKNOWN";
    }

    protected base(power: ProjectorPower): ProjectorInformation {
        return { ...this.info, power, readAt: new Date().toISOString() };
    }
}
