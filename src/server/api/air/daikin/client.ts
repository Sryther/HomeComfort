import { ControlInfo, DaikinAC, DaikinDiscovery, SetSpecialModeRequest, SpecialModeKind, SpecialModeState } from "daikin-controller";

import { DaikinAirConditionerDocument } from "../../../data/models/air/daikin/AirConditionner";

/**
 * Access to the Daikin air conditioners, through the local HTTP API of their
 * Wi-Fi adapter (daikin-controller 2.x).
 */

/** Some adapter firmwares only accept GET requests. */
const OPTIONS = { useGetToPost: true };

type Callback<T> = (err: Error | null, result: T | null) => void;

/** One connection per address: creating one reads the basic and model information of the unit. */
const connections = new Map<string, Promise<DaikinAC>>();

export const addressOf = (ac: Pick<DaikinAirConditionerDocument, "ip4" | "ip6">): string => String(ac.ip4 || ac.ip6 || "");

/** The connection to an air conditioner, created on first use and kept (without polling). */
export function connect(ac: Pick<DaikinAirConditionerDocument, "ip4" | "ip6">): Promise<DaikinAC> {
    const address = addressOf(ac);
    let connection = connections.get(address);
    if (!connection) {
        connection = new Promise<DaikinAC>((resolve, reject) => {
            const daikin: DaikinAC = new DaikinAC(address, OPTIONS, (err) => (err ? reject(err) : resolve(daikin)));
        });
        connections.set(address, connection);
        // A unit that did not answer is asked again next time.
        connection.catch(() => connections.delete(address));
    }
    return connection;
}

/** Calls a callback method of daikin-controller as a promise. */
export function call<T>(run: (callback: Callback<T>) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        try {
            run((err, result) => (err ? reject(err) : resolve(result as T)));
        } catch (error) {
            reject(error);
        }
    });
}

export const getControl = (daikin: DaikinAC) => call<ControlInfo>((cb) => daikin.getACControlInfo(cb));

/** Changes some settings; the others are read from the unit and sent back unchanged. */
export const setControl = (daikin: DaikinAC, values: Partial<ControlInfo>) =>
    call<ControlInfo>((cb) => daikin.setACControlInfo(values, cb));

/** Turns a special mode (streamer, powerful, econo) on or off. */
export const setSpecialMode = (daikin: DaikinAC, kind: SpecialModeKind, on: boolean) =>
    call<unknown>((cb) => daikin.setACSpecialMode(new SetSpecialModeRequest(on ? SpecialModeState.ON : SpecialModeState.OFF, kind), cb));

/** The special modes running, as the unit reports them ("2", "12/13"…). */
export const activeSpecialModes = (control: ControlInfo | null): string[] =>
    String(control?.specialMode ?? "").split("/").filter(Boolean);

/** Looks for the units on the local network (UDP broadcast). */
export function discover(count: number): Promise<{ [address: string]: string }> {
    return new Promise((resolve) => {
        new DaikinDiscovery(count, resolve);
    });
}
