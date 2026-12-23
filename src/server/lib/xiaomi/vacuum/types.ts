/**
 * What Helix knows how to do with a robot vacuum, whatever its protocol
 * (old Roborock commands, or MIoT properties and actions).
 */

/** The state of the robot, in a few families. */
export type VacuumActivity =
    | "cleaning"   // vacuuming, mopping, mapping
    | "paused"
    | "returning"  // going back to its base
    | "charging"
    | "docked"     // on its base, charged
    | "idle"       // stopped away from its base
    | "error"
    | "other";     // updating, remote control, base working…

export interface FanSpeed {
    /** Value sent to the robot. */
    value: number;
    /** French name. */
    label: string;
}

/** What the robot does when it starts: vacuum, mop, or both. */
export interface CleaningMode {
    /** Value sent to the robot. */
    value: number;
    /** French name. */
    label: string;
}

export interface VacuumStatus {
    model: string;
    /** Commercial name, when known. */
    modelName?: string;
    activity: VacuumActivity;
    /** What the robot does, in French ("En charge", "Retour à la base"…). */
    label: string;
    /** Raw state code of the robot. */
    stateCode?: number;
    batteryLevel?: number;
    /** Kept for the clients of the first version of the API. */
    cleaning: boolean;
    charging: boolean;
    /** Paused (or interrupted to recharge): "resume" goes on with the same cleaning. */
    resumable: boolean;
    fanSpeed?: number;
    fanSpeeds: FanSpeed[];
    /** Robots that also mop: the mode used by the next start, and the modes to choose from. */
    cleaningMode?: number;
    cleaningModes?: CleaningMode[];
    /** 0 when there is none. */
    errorCode: number;
    errorLabel?: string;
    /** Of the current or last cleaning. */
    cleanedArea?: number;
    cleaningTime?: number;
}

export type VacuumAction = "start" | "pause" | "resume" | "stop" | "dock" | "locate";

export const VACUUM_ACTIONS: VacuumAction[] = ["start", "pause", "resume", "stop", "dock", "locate"];

/** Where the robot uploaded its map in the Xiaomi cloud. */
export type MapSource =
    /** `version`: the value the robot gives, which changes with each map it uploads. */
    | { format: "dreame"; objectName: string; key?: string; version?: string }
    | { format: "roborock"; objectName: string };

export interface VacuumDriver {
    readonly model: string;
    /** The current map, uploaded by the robot; undefined when the robot has none. */
    mapSource?(): Promise<MapSource | undefined>;
    status(): Promise<VacuumStatus>;
    /** `cleaningMode`, for "start": one of `cleaningModes()`. */
    run(action: VacuumAction, options?: { cleaningMode?: number }): Promise<void>;
    /** Robots that also mop: the modes "start" accepts. */
    cleaningModes?(): CleaningMode[];
    setFanSpeed(value: number): Promise<void>;
    fanSpeeds(): FanSpeed[];
}
