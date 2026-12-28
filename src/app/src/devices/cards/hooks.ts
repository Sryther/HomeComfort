import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { live } from "../../live/live";

/** Whether the device answers. */
export type Reach = "loading" | "online" | "offline";

/** Delays before trying again a device that does not answer: 15 s, 30 s, then every minute. */
const RETRY_DELAYS = [15000, 30000, 60000];

export interface LiveTopic<T> {
    /** The GET route that gives the state, followed through /api/live (e.g. `/air/daikin/<id>/information`). */
    topic: string;
    /** Turns the data received into the state (as the fetcher does); the data as it is when omitted. */
    parse?: (data: unknown) => T;
}

/** Whether the live stream of the server can be used (it can stop being, e.g. behind a proxy). */
function useLiveAvailable(): boolean {
    const [available, setAvailable] = useState(() => live.available());
    useEffect(() => live.onStatus(setAvailable), []);
    return available;
}

/**
 * The state of a device: pushed by the server when `liveTopic` is given and
 * the live stream works (the server reads the device once for every screen,
 * and at once after an action), otherwise read every `intervalMs` while the
 * page is visible. When the device does not answer, it is shown as offline and
 * asked again later, less and less often.
 *
 * `refresh` reads the state now; `updatedAt` is when it was last read.
 */
export function usePolling<T>(fetcher: () => Promise<T>, intervalMs = 5000, liveTopic?: LiveTopic<T>) {
    const [data, setDataState] = useState<T | undefined>(undefined);
    const [reach, setReach] = useState<Reach>("loading");
    const [updatedAt, setUpdatedAt] = useState(() => Date.now());
    const failures = useRef(0);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const running = useRef(false);
    const mounted = useRef(true);
    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;
    const parseRef = useRef(liveTopic?.parse);
    parseRef.current = liveTopic?.parse;

    const liveAvailable = useLiveAvailable();
    const topic = liveTopic?.topic;
    const useLive = !!topic && liveAvailable;
    const useLiveRef = useRef(useLive);
    useLiveRef.current = useLive;

    const setData = useCallback((value: React.SetStateAction<T | undefined>) => {
        setDataState(value);
        setUpdatedAt(Date.now());
    }, []);

    const poll = useCallback(async () => {
        clearTimeout(timer.current);
        if (running.current) return;
        running.current = true;
        let delay = intervalMs;
        try {
            const result = await fetcherRef.current();
            if (!mounted.current) return;
            failures.current = 0;
            setData(result);
            setReach("online");
        } catch {
            if (!mounted.current) return;
            delay = RETRY_DELAYS[Math.min(failures.current, RETRY_DELAYS.length - 1)];
            failures.current++;
            setReach("offline");
        } finally {
            running.current = false;
        }
        // With the live stream, the server reads the device: no timer here.
        if (mounted.current && !document.hidden && !useLiveRef.current) timer.current = setTimeout(poll, delay);
    }, [intervalMs, setData]);

    // Live: the states pushed by the server.
    useEffect(() => {
        if (!useLive || !topic) return;
        clearTimeout(timer.current);
        return live.subscribe(topic, (state) => {
            if (!mounted.current) return;
            if (state.ok) {
                setDataState(parseRef.current ? parseRef.current(state.data) : state.data as T);
                setUpdatedAt(state.at);
                setReach("online");
            } else {
                setReach("offline");
            }
        });
    }, [useLive, topic]);

    // Without it: read now, then every intervalMs while the page is shown.
    useEffect(() => {
        mounted.current = true;
        if (useLive) return () => { mounted.current = false; };
        poll();
        // Pause while the page is hidden; read again as soon as it is shown.
        const onVisibility = () => {
            if (document.hidden) clearTimeout(timer.current);
            else poll();
        };
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            mounted.current = false;
            clearTimeout(timer.current);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [poll, useLive]);

    return { data, setData, reach, refresh: poll, updatedAt };
}

interface ActionOptions {
    /** Shown once the action is done; nothing is shown when omitted. */
    success?: string;
    /** What could not be done, e.g. "allumer la climatisation". */
    failure: string;
}

/**
 * Runs the actions of a device: tells which one is running (to disable the
 * buttons) and says plainly what failed, naming the device.
 */
export function useDeviceAction(deviceName: string, onDone?: () => void) {
    const [pending, setPending] = useState<string | null>(null);

    const run = useCallback(async (key: string, action: () => Promise<unknown>, options: ActionOptions): Promise<boolean> => {
        setPending(key);
        try {
            await action();
            if (options.success) toast.success(`${deviceName} : ${options.success}`);
            onDone?.();
            return true;
        } catch {
            toast.error(`${deviceName} : impossible de ${options.failure}.`);
            return false;
        } finally {
            setPending(null);
        }
    }, [deviceName, onDone]);

    return { pending, run };
}

/** Calls `send` with the last value once it has not changed for `delayMs` (sliders, +/- buttons). */
export function useDebouncedSender<T>(send: (value: T) => void, delayMs = 600) {
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const sendRef = useRef(send);
    sendRef.current = send;
    useEffect(() => () => clearTimeout(timer.current), []);
    return useCallback((value: T) => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => sendRef.current(value), delayMs);
    }, [delayMs]);
}
