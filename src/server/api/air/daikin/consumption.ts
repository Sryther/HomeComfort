import axios from "axios";

import { DaikinAirConditionerDocument } from "../../../data/models/air/daikin/AirConditionner";
import { addressOf, call, connect } from "./client";

/**
 * Electricity used by an air conditioner, as its Wi-Fi adapter counts it
 * (same readings as pydaikin):
 * - `aircon/get_week_power`: `datas`, the last 7 days in Wh, today last;
 *   `today_runtime`, minutes of operation today;
 * - `aircon/get_year_power`: `this_year` and `previous_year`, 12 months in kWh;
 * - `aircon/get_day_power_ex` (recent adapters): `curr_day_heat|cool` and
 *   `prev_1day_heat|cool`, 24 hours in 0.1 kWh, heating and cooling apart.
 * An adapter that is not connected to the Daikin cloud may not know the date:
 * the readings it gives are then empty.
 */

export interface DayConsumption { date: string; kWh: number }
export interface HourConsumption { hour: number; heat: number; cool: number }

export interface Consumption {
    unit: "kWh";
    /** The last 7 days, today last. */
    days: DayConsumption[] | null;
    /** Minutes of operation today. */
    todayRuntime: number | null;
    /** Hour by hour, heating and cooling apart (recent adapters). */
    hours: { today: HourConsumption[]; yesterday: HourConsumption[] } | null;
    /** Month by month (January first). */
    months: { year: number; thisYear: number[]; previousYear: number[] } | null;
    readAt: string;
}

/** Read at most every 10 minutes: the counters change slowly and the adapters don't like many requests. */
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, Consumption>();

const numbers = (value: unknown): number[] | null => {
    if (Array.isArray(value)) return value.map(Number).filter(Number.isFinite);
    if (typeof value === "string" && value) return value.split("/").map(Number).filter(Number.isFinite);
    return null;
};

const round = (value: number) => Math.round(value * 100) / 100;

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** `ret=OK,a=1/2,b=3` */
function parseAnswer(text: string): Record<string, string> {
    const fields: Record<string, string> = {};
    for (const part of String(text).split(",")) {
        const at = part.indexOf("=");
        if (at > 0) fields[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim());
    }
    return fields;
}

async function dayPowerEx(ac: DaikinAirConditionerDocument): Promise<Consumption["hours"]> {
    try {
        const answer = await axios.get(`http://${addressOf(ac)}/aircon/get_day_power_ex`, { timeout: 5000, responseType: "text" });
        const fields = parseAnswer(answer.data);
        if (fields.ret !== "OK") return null;
        const hours = (heat: string, cool: string) => {
            const h = numbers(fields[heat]) ?? [];
            const c = numbers(fields[cool]) ?? [];
            if (!h.length && !c.length) return [];
            return Array.from({ length: Math.max(h.length, c.length) }, (_, hour) => ({ hour, heat: round((h[hour] ?? 0) / 10), cool: round((c[hour] ?? 0) / 10) }));
        };
        const today = hours("curr_day_heat", "curr_day_cool");
        const yesterday = hours("prev_1day_heat", "prev_1day_cool");
        return today.length || yesterday.length ? { today, yesterday } : null;
    } catch {
        return null;
    }
}

export async function consumptionOf(ac: DaikinAirConditionerDocument, now = new Date()): Promise<Consumption> {
    const key = String(ac._id);
    const cached = cache.get(key);
    if (cached && now.getTime() - new Date(cached.readAt).getTime() < CACHE_MS) return cached;

    const daikin = await connect(ac);
    const week: any = await call((cb) => daikin.getACWeekPower(cb)).catch(() => null);
    const year: any = await call((cb) => daikin.getACYearPower(cb)).catch(() => null);
    const hours = await dayPowerEx(ac);

    const datas = numbers(week?.data);
    const days = datas && datas.length
        ? datas.map((wh, index) => {
            const date = new Date(now);
            date.setDate(now.getDate() - (datas.length - 1 - index));
            return { date: isoDay(date), kWh: round(wh / 1000) };
        })
        : null;
    const thisYear = numbers(year?.currentYear);
    const previousYear = numbers(year?.previousYear);

    const consumption: Consumption = {
        unit: "kWh",
        days,
        todayRuntime: Number.isFinite(Number(week?.todayRuntime)) ? Number(week.todayRuntime) : null,
        hours,
        months: thisYear?.length || previousYear?.length
            ? { year: now.getFullYear(), thisYear: (thisYear ?? []).map(round), previousYear: (previousYear ?? []).map(round) }
            : null,
        readAt: now.toISOString(),
    };
    cache.set(key, consumption);
    return consumption;
}
