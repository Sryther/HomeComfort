import { log } from "../../logger";
import { ProjectorInformation, ProjectorModelInfo, ProjectorPower, ProjectorSource, VideoProjector } from "../VideoProjector";
import { EscVpNetError, isBusy, Send, session } from "./EscVpNet";
import { isSerialBusy, serialSession } from "./EscVpSerial";

const SCOPE = "EPSON";

/** `PWR?`: 00 standby (network off), 01 on, 02 warming up, 03 cooling down, 04 standby (network on), 05 abnormal standby, 07–09 standby (A/V, wireless…). */
const POWER: Record<string, ProjectorPower> = {
    "00": "off", "01": "on", "02": "warming", "03": "cooling", "04": "off", "05": "error", "07": "off", "08": "off", "09": "off",
};

/** `ERR?` codes of the ESC/VP21 reference. */
const FAULTS: Record<string, string> = {
    "01": "Problème de ventilateur",
    "03": "La source lumineuse ne s’est pas allumée",
    "04": "Température interne trop élevée",
    "06": "Problème de source lumineuse",
    "07": "Capot de la lampe ouvert",
    "08": "Problème de filtre",
    "0A": "Problème de diaphragme automatique",
    "0B": "Problème interne",
    "0C": "Débit d’air insuffisant",
    "0D": "Problème de capteur du filtre à air",
    "0E": "Problème d’alimentation",
    "0F": "Problème d’obturateur",
    "10": "Problème de refroidissement",
    "11": "Problème de pompe de refroidissement",
    "15": "Obstacle détecté devant l’objectif",
};

/** How long a command may take: the projector only answers once it is done (warming up: up to a minute). */
const POWER_TIMEOUT = 90_000;
/** A power command answers at once when refused; else it is left to finish in the background. */
const POWER_SETTLE = 4_000;

/** How Helix reaches the projector: its network port (ESC/VP.net) or its RS-232 port. */
export type EpsonConnection = "network" | "serial";

export interface EpsonSettings {
    connection?: EpsonConnection;
    host?: string;
    port?: number;
    password?: string;
    serialPortPath?: string;
}

/**
 * Epson projectors, driven by ESC/VP21 commands, over their RS-232 port
 * (9600 bauds, through a USB adapter on the server) or over the network
 * (ESC/VP.net). The commands and the answers are the same; the settings below
 * are those of the network.
 * On the projector (EH-QS100 user's guide, Network > Network Settings >
 * Projector Control): "Command Communication" set to *Compatible*, which
 * authenticates with the "Monitor Password" in plain text (*Protected* uses
 * another authentication); the Monitor Password must be set once in Epson
 * Web Control. In standby, "Standby Mode: Communication On" (Operation menu)
 * keeps the network on, so that Helix can turn it on; it then answers `PWR?`
 * and `ERR?` only.
 */
export abstract class EpsonProjector extends VideoProjector {
    /** The inputs when the projector does not give its list (`SOURCELIST?`). */
    protected abstract readonly defaultSources: ProjectorSource[];
    readonly connection: EpsonConnection;
    /** Opens a session with the projector, through its port. */
    private readonly session: <T>(work: (send: Send) => Promise<T>) => Promise<T>;
    private readonly busy: () => boolean;
    /** The projector, for the states kept in memory: its address or its serial port. */
    private readonly key: string;

    /** Last state read, given while a long command (power) holds the connection. */
    private static last = new Map<string, ProjectorInformation>();
    private static pending = new Map<string, "warming" | "cooling">();

    constructor(name: string, settings: EpsonSettings) {
        super(name);
        this.connection = settings.connection === "serial" ? "serial" : "network";
        if (this.connection === "serial") {
            if (!settings.serialPortPath) throw new EscVpNetError("command", `Renseignez le port série de « ${name} ».`, 400);
            const target = { name, serialPortPath: settings.serialPortPath };
            this.session = (work) => serialSession(target, work);
            this.busy = () => isSerialBusy(target);
            this.key = `serial:${target.serialPortPath}`;
        } else {
            if (!settings.host) throw new EscVpNetError("command", `Renseignez l’adresse IP de « ${name} ».`, 400);
            const target = { name, host: settings.host, port: settings.port, password: settings.password || undefined };
            this.session = (work) => session(target, work);
            this.busy = () => isBusy(target);
            this.key = `${target.host}:${target.port ?? ""}`;
        }
    }

    protected static infoOf(model: string, label: string, transitionSeconds = 30, inputs?: ProjectorSource[]): ProjectorModelInfo {
        return {
            brand: "epson",
            brandLabel: "Epson",
            model,
            label,
            // The default one: each projector says which it uses (`connection`).
            connection: "network",
            capabilities: { detailedPower: true, sources: true, mute: true },
            transitionSeconds,
            inputs,
        };
    }

    /** Runs a power command; answers as soon as it is refused or, else, after a few seconds (it goes on meanwhile). */
    private async power(command: "PWR ON" | "PWR OFF", pending: "warming" | "cooling"): Promise<void> {
        const turningOn = command === "PWR ON";
        EpsonProjector.pending.set(this.key, pending);
        const run = this.session(async (send) => {
            const power = POWER[value(await send("PWR?")) ?? ""] ?? "unknown";
            // Already there, or on its way: nothing to do.
            if (turningOn ? power === "on" || power === "warming" : power === "off" || power === "cooling") return;
            if (turningOn && power === "cooling") {
                throw new EscVpNetError("command", `« ${this.name} » s’éteint : il pourra être rallumé dans ${this.info.transitionSeconds} secondes environ.`, 409);
            }
            if (!turningOn && power === "warming") {
                throw new EscVpNetError("command", `« ${this.name} » démarre : il pourra être éteint une fois allumé.`, 409);
            }
            await send(command, POWER_TIMEOUT);
        })
            .finally(() => { if (EpsonProjector.pending.get(this.key) === pending) EpsonProjector.pending.delete(this.key); });
        run.catch((error) => log.warn(SCOPE, `${command} on ${this.key} did not end well.`, error));
        await Promise.race([run, new Promise((resolve) => setTimeout(resolve, POWER_SETTLE))]);
    }

    /** The state says through which port the projector is driven. */
    protected base(power: ProjectorPower): ProjectorInformation {
        return { ...super.base(power), connection: this.connection };
    }

    powerOn() { return this.power("PWR ON", "warming"); }
    powerOff() { return this.power("PWR OFF", "cooling"); }

    /**
     * `waitUntilOn` (a routine that turns the projector on, then chooses the
     * input): while it warms up, waits for it to be on.
     */
    async setSource(code: string, { waitUntilOn = false }: { waitUntilOn?: boolean } = {}): Promise<void> {
        const value = String(code).toUpperCase();
        if (!/^[0-9A-F]{2}$/.test(value)) throw new EscVpNetError("command", "Code d’entrée invalide (deux chiffres hexadécimaux, par exemple 30 pour HDMI1).", 400);
        const until = Date.now() + (this.info.transitionSeconds * 3 + 15) * 1000;
        for (;;) {
            try {
                await this.session(async (send) => {
                    await this.mustBeOn(send, "changer d’entrée");
                    await send(`SOURCE ${value}`, 15_000);
                });
                return;
            } catch (error) {
                const warming = error instanceof EscVpNetError && /il démarre/.test(error.message);
                if (!waitUntilOn || !warming || Date.now() > until) throw error;
                await new Promise((resolve) => setTimeout(resolve, 3000));
            }
        }
    }

    async setMute(muted: boolean): Promise<void> {
        await this.session(async (send) => {
            await this.mustBeOn(send, muted ? "couper l’image" : "rétablir l’image");
            await send(`MUTE ${muted ? "ON" : "OFF"}`);
        });
    }

    private async mustBeOn(send: Send, what: string) {
        const power = POWER[value(await send("PWR?")) ?? ""] ?? "unknown";
        if (power !== "on") {
            const why = power === "warming" ? "il démarre" : power === "cooling" ? "il s’éteint" : "il est éteint";
            throw new EscVpNetError("command", `Impossible de ${what} : ${why}.`, 409);
        }
    }

    async information(): Promise<ProjectorInformation> {
        const pending = EpsonProjector.pending.get(this.key);
        if (pending && this.busy()) {
            // The power command holds the connection: what was known, and what is happening.
            const last = EpsonProjector.last.get(this.key);
            return { ...(last ?? this.base(pending)), power: pending, readAt: new Date().toISOString() };
        }
        const information = await this.session((send) => this.read(send));
        EpsonProjector.last.set(this.key, information);
        return information;
    }

    /** Reads what the projector gives in its state; a refused question is left out. */
    protected async read(send: Send): Promise<ProjectorInformation> {
        const ask = async (command: string) => {
            try {
                return value(await send(command));
            } catch (error) {
                if (error instanceof EscVpNetError && error.failure === "command") return null;
                throw error;
            }
        };
        const power = POWER[(await ask("PWR?")) ?? ""] ?? "unknown";
        const information = this.base(power);
        const fault = await ask("ERR?");
        information.fault = fault && fault !== "00" ? { code: fault, label: FAULTS[fault] ?? `Erreur n° ${fault}` } : null;
        if (power === "on") {
            information.source = await ask("SOURCE?");
            information.sources = parseSourceList(await ask("SOURCELIST?")) ?? this.defaultSources;
            const mute = await ask("MUTE?");
            information.muted = mute === null ? null : mute === "ON";
            const hours = await ask("LAMP?");
            information.lightSourceHours = hours && /^\d+/.test(hours) ? Number(hours.split(/\s+/)[0]) : null;
        } else {
            information.sources = this.defaultSources;
        }
        const serial = await ask("SNO?");
        information.serialNumber = serial || null;
        return information;
    }
}

/** "PWR=01" → "01" */
function value(answer: string): string | null {
    const at = answer.indexOf("=");
    return at >= 0 ? answer.slice(at + 1).trim() : null;
}

/** "30 HDMI1 A0 HDMI2 53 LAN" → codes and names (a name may hold spaces). */
export function parseSourceList(text: string | null): ProjectorSource[] | null {
    if (!text) return null;
    const sources: ProjectorSource[] = [];
    for (const token of text.split(/\s+/).filter(Boolean)) {
        if (/^[0-9A-F]{2}$/.test(token)) sources.push({ code: token, label: "" });
        else if (sources.length) sources[sources.length - 1].label = `${sources[sources.length - 1].label} ${token}`.trim();
    }
    const named = sources.filter((s) => s.label);
    return named.length ? named : null;
}
