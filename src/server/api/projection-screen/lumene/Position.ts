import ScreenMotion from "../../../data/models/projection-screen/ScreenMotion";

export const DEFAULT_TRAVEL_TIME = 30;

export type ScreenCommand = "down" | "up" | "stop";

/** Where the screen is, as far as Helix can tell from the commands it sent. */
export interface ScreenPosition {
    /** 0 rolled up, 100 all the way down; null when unknown. */
    position: number | null;
    /** Moving now, as estimated. */
    moving: "down" | "up" | null;
    /** "up", "down", "partial" (stopped between the two), "moving", or "unknown". */
    state: "up" | "down" | "partial" | "moving" | "unknown";
    /** Estimated end of the move, ISO date. */
    until?: string;
    lastCommand?: ScreenCommand;
    lastCommandAt?: string;
    travelTime: number;
    /** Always true: the screen does not report its position. */
    estimated: true;
}

const clamp = (value: number) => Math.min(100, Math.max(0, value));

/** The position at `now`, from the last command. */
export function estimate(motion: { command: string; at: Date; from: number | null } | null, travelTime: number, now = Date.now()): ScreenPosition {
    const travel = Math.max(1, travelTime) * 1000;
    const base = { travelTime, estimated: true as const, lastCommand: motion?.command as ScreenCommand | undefined, lastCommandAt: motion?.at.toISOString() };
    if (!motion) return { ...base, position: null, moving: null, state: "unknown" };
    if (motion.command === "stop") {
        const position = motion.from;
        return { ...base, position, moving: null, state: position === null ? "unknown" : position >= 100 ? "down" : position <= 0 ? "up" : "partial" };
    }
    const direction = motion.command === "down" ? 1 : -1;
    // Unknown start: the farthest one, so "done" is never announced too early.
    const from = motion.from ?? (direction > 0 ? 0 : 100);
    const target = direction > 0 ? 100 : 0;
    const elapsed = now - motion.at.getTime();
    const position = clamp(from + direction * 100 * (elapsed / travel));
    if (position === target) return { ...base, position, moving: null, state: direction > 0 ? "down" : "up" };
    const until = new Date(motion.at.getTime() + Math.abs(target - from) / 100 * travel).toISOString();
    return { ...base, position: Math.round(position), moving: direction > 0 ? "down" : "up", state: "moving", until };
}

/** The estimated position of a screen now. */
export async function positionOf(id: string, travelTime = DEFAULT_TRAVEL_TIME): Promise<ScreenPosition> {
    const motion = await ScreenMotion.findById(id).lean();
    return estimate(motion ? { command: motion.command, at: new Date(motion.at), from: motion.from ?? null } : null, travelTime);
}

/** Records a command just sent; gives the position from then on. */
export async function recordCommand(id: string, command: ScreenCommand, travelTime = DEFAULT_TRAVEL_TIME): Promise<ScreenPosition> {
    const current = await positionOf(id, travelTime);
    const at = new Date();
    const from = current.position === null ? null : current.position;
    await ScreenMotion.findByIdAndUpdate(id, { command, at, from }, { upsert: true });
    return estimate({ command, at, from }, travelTime, at.getTime());
}
