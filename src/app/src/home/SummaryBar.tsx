import React, { useEffect, useMemo, useState } from "react";
import { Box, Tooltip, Typography } from "@mui/material";
import { Home, Park, PowerSettingsNew, WarningAmber, CloudOff } from "@mui/icons-material";

import { live, LiveState } from "../live/live";
import { formatNumber } from "../devices/cards/format";
import { deviceKey, HomeDevice } from "./homeDevices";

/** The state of each device followed by the cards: its live topic. */
function topicOf(device: HomeDevice): string | null {
    switch (device.kind) {
        case "air": return `/air/daikin/${device.id}/information`;
        case "light": return device.bridgeId ? `/light/hue/bridge/${device.bridgeId}/light/${device.id}/state` : null;
        case "computer": return `/network/endpoints/${device.id}/alive`;
        case "projector": return `${device.path ?? "/video-projector/viewsonic"}/${device.id}/information`;
        case "vacuum": return `/cleaning/roborocks/devices/${device.id}/capabilities/state`;
        default: return null;
    }
}

const reading = (value: unknown): number | null => {
    if (value === null || value === undefined || value === "" || value === "-") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};

interface Reading { on: boolean; alert: string | null; indoor: number | null; outdoor: number | null }

function readingOf(device: HomeDevice, state: LiveState): Reading {
    const data: any = state.data;
    const none: Reading = { on: false, alert: null, indoor: null, outdoor: null };
    switch (device.kind) {
        case "air": return {
            ...none,
            on: data?.acControl?.power === true,
            indoor: reading(data?.acSensor?.indoorTemperature),
            outdoor: reading(data?.acSensor?.outdoorTemperature),
        };
        case "light": return { ...none, on: data?.on === true };
        case "computer": return { ...none, on: data === true };
        case "projector": return {
            ...none,
            on: data?.power === "on" || data?.power === "warming",
            alert: data?.fault ? `${device.name} : ${data.fault.label}` : null,
        };
        case "vacuum": {
            const activity = data?.activity ?? (data?.cleaning ? "cleaning" : "idle");
            return {
                ...none,
                on: activity === "cleaning" || activity === "returning",
                alert: activity === "error" || (data?.errorCode ?? 0) > 0 ? `${device.name} est en erreur` : null,
            };
        }
        default: return none;
    }
}

const Part = ({ icon, children, title, color }: { icon: React.ReactElement; children: React.ReactNode; title?: string; color?: string }) => {
    const content = (
        <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, color, whiteSpace: "nowrap", "& svg": { fontSize: 16 } }}>
            {icon}{children}
        </Box>
    );
    return title ? <Tooltip title={title}><span tabIndex={0}>{content}</span></Tooltip> : content;
};

export interface HomeSummary {
    on: string[];
    alerts: string[];
    offline: string[];
    /** Mean of the indoor temperatures read. */
    indoor: number | null;
    outdoor: number | null;
    /** How many devices have a known state. */
    followed: number;
}

/**
 * The summary of some devices, from the same live states as the cards (no
 * extra reading of the devices: the topics are shared).
 */
export function useHomeSummary(devices: HomeDevice[]): HomeSummary {
    const [states, setStates] = useState<Record<string, LiveState>>({});

    useEffect(() => {
        const unsubscribes = devices.flatMap((device) => {
            const topic = topicOf(device);
            if (!topic) return [];
            const key = deviceKey(device);
            return [live.subscribe(topic, (state: LiveState) => setStates((current) => ({ ...current, [key]: state })))];
        });
        return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    }, [devices]);

    return useMemo(() => {
        const on: string[] = [];
        const alerts: string[] = [];
        const offline: string[] = [];
        const indoor: number[] = [];
        let outdoor: number | null = null;
        for (const device of devices) {
            const state = states[deviceKey(device)];
            if (!state) continue;
            if (!state.ok) {
                offline.push(device.name);
                continue;
            }
            const r = readingOf(device, state);
            if (r.on) on.push(device.name);
            if (r.alert) alerts.push(r.alert);
            if (r.indoor !== null) indoor.push(r.indoor);
            if (r.outdoor !== null && outdoor === null) outdoor = r.outdoor;
        }
        const followed = devices.filter((d) => topicOf(d) && states[deviceKey(d)]).length;
        return { on, alerts, offline, indoor: indoor.length ? indoor.reduce((a, b) => a + b, 0) / indoor.length : null, outdoor, followed };
    }, [devices, states]);
}

export const formatTemperature = (value: number) => `${formatNumber(Math.round(value * 2) / 2)}\u00a0°C`;
const list = (names: string[]) => names.join(", ");

/** The parts of a summary, separated by "·". */
function summaryParts(summary: HomeSummary, { outdoor = true, allOff = "Tout est éteint" }: { outdoor?: boolean; allOff?: string | null } = {}): React.ReactElement[] {
    const parts = [
        summary.indoor !== null && <Part key="in" icon={<Home />} title="Température intérieure (climatiseurs)">{formatTemperature(summary.indoor)}</Part>,
        outdoor && summary.outdoor !== null && <Part key="out" icon={<Park />} title="Température extérieure">{formatTemperature(summary.outdoor)}</Part>,
        (summary.on.length > 0 || allOff) && <Part key="on" icon={<PowerSettingsNew />} title={summary.on.length ? list(summary.on) : undefined}>
            {summary.on.length === 0 ? allOff : `${summary.on.length} allumé${summary.on.length > 1 ? "s" : ""}`}
        </Part>,
        summary.alerts.length > 0 && <Part key="alert" icon={<WarningAmber />} color="warning.main" title={list(summary.alerts)}>
            {summary.alerts.length} alerte{summary.alerts.length > 1 ? "s" : ""}
        </Part>,
        summary.offline.length > 0 && <Part key="off" icon={<CloudOff />} title={list(summary.offline)}>
            {summary.offline.length} hors ligne
        </Part>,
    ].filter(Boolean) as React.ReactElement[];
    return parts.flatMap((part, index) => index === 0 ? [part] : [<Box component="span" key={`sep-${index}`} aria-hidden sx={{ opacity: 0.5 }}>·</Box>, part]);
}

/**
 * One discreet line under the title: the temperatures read by the air
 * conditioners, how many devices are on, and what needs attention. It shows
 * only what is known.
 */
export default function SummaryBar({ devices }: { devices: HomeDevice[] }) {
    const summary = useHomeSummary(devices);
    if (summary.followed === 0) return null;
    return (
        <Typography
            component="p"
            variant="body2"
            aria-label="Résumé de la maison"
            sx={{ color: "text.secondary", display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.25, mt: -1, mb: 2.5 }}
        >
            {summaryParts(summary)}
        </Typography>
    );
}

/**
 * Next to the name of a room: its temperature, what is on, what does not
 * answer; the number of devices while their states are not known yet.
 */
export function RoomSummary({ devices }: { devices: HomeDevice[] }) {
    const summary = useHomeSummary(devices);
    const count = `${devices.length} équipement${devices.length > 1 ? "s" : ""}`;
    // Calm: what is on and what does not answer; "all off" goes without saying.
    const parts = summaryParts(summary, { outdoor: false, allOff: null });
    return (
        <Typography component="span" variant="body2" sx={{ color: "text.secondary", display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: 1, rowGap: 0.25 }}>
            {summary.followed === 0 || parts.length === 0 ? count : parts}
        </Typography>
    );
}
