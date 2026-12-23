import cronstrue from "cronstrue/i18n";

/** Days of the week, as numbered by CRON (0 = Sunday), in the French order (Monday first). */
export const WEEK: Array<{ day: number; short: string; long: string }> = [
    { day: 1, short: "L", long: "lundi" },
    { day: 2, short: "M", long: "mardi" },
    { day: 3, short: "M", long: "mercredi" },
    { day: 4, short: "J", long: "jeudi" },
    { day: 5, short: "V", long: "vendredi" },
    { day: 6, short: "S", long: "samedi" },
    { day: 0, short: "D", long: "dimanche" },
];

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS = [1, 2, 3, 4, 5];
export const WEEKEND = [0, 6];

/** A schedule as the wizard shows it: a time and days of the week. */
export interface When {
    hour: number;
    minute: number;
    /** CRON numbering, 0 = Sunday. */
    days: number[];
}

const sameDays = (a: number[], b: number[]) => a.length === b.length && a.every((day) => b.includes(day));

/** Reads the days field of a CRON expression ("*", "1-5", "0,6", "MON-FRI"…). */
function parseDays(field: string): number[] | null {
    if (field === "*" || field === "?") return [...EVERY_DAY];
    const names = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const toDay = (token: string): number | null => {
        const index = names.indexOf(token.toUpperCase());
        if (index >= 0) return index;
        if (!/^\d$/.test(token)) return null;
        const day = Number(token);
        return day === 7 ? 0 : day <= 6 ? day : null;
    };
    const days = new Set<number>();
    for (const part of field.split(",")) {
        const [from, to] = part.split("-");
        const start = toDay(from);
        if (start === null) return null;
        if (to === undefined) {
            days.add(start);
            continue;
        }
        const end = toDay(to);
        if (end === null) return null;
        const last = end < start ? end + 7 : end;
        for (let day = start; day <= last; day++) days.add(day % 7);
    }
    return [...days];
}

/**
 * Reads a CRON expression made of a time and days of the week
 * ("30 7 * * 1-5"); anything else (every 5 minutes, monthly…) is left to the
 * advanced mode and gives null.
 */
export function parseCron(expression: string): When | null {
    const fields = expression.trim().split(/\s+/);
    if (fields.length !== 5) return null;
    const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
    if (!/^\d{1,2}$/.test(minute) || !/^\d{1,2}$/.test(hour) || dayOfMonth !== "*" || month !== "*") return null;
    const days = parseDays(dayOfWeek);
    if (!days || days.length === 0) return null;
    const when = { hour: Number(hour), minute: Number(minute), days };
    return when.hour < 24 && when.minute < 60 ? when : null;
}

/** Writes the CRON expression of a time and days of the week. */
export function toCron(when: When): string {
    const days = [...new Set(when.days)].sort((a, b) => a - b);
    let field: string;
    if (days.length === 7) field = "*";
    else if (sameDays(days, WEEKDAYS)) field = "1-5";
    else field = days.join(",");
    return `${when.minute} ${when.hour} * * ${field}`;
}

export const formatTime = (hour: number, minute: number) => `${hour} h ${String(minute).padStart(2, "0")}`;

/** "Tous les jours", "En semaine", "Le week-end", "Le lundi et le jeudi"… */
export function describeDays(days: number[]): string {
    if (days.length === 7) return "Tous les jours";
    if (sameDays(days, WEEKDAYS)) return "En semaine";
    if (sameDays(days, WEEKEND)) return "Le week-end";
    const names = WEEK.filter((d) => days.includes(d.day)).map((d) => d.long);
    if (names.length === 1) return `Le ${names[0]}`;
    return `Le ${names.slice(0, -1).join(", ")} et le ${names[names.length - 1]}`;
}

/** The schedule in a sentence: "En semaine à 7 h 00". */
export function describeCron(expression: string): string {
    const when = parseCron(expression);
    if (when) return `${describeDays(when.days)} à ${formatTime(when.hour, when.minute)}`;
    try {
        return cronstrue.toString(expression, { locale: "fr", use24HourTimeFormat: true });
    } catch {
        return `Expression CRON « ${expression} »`;
    }
}

/** Whether CRON can read the expression (checked with its description). */
export function isValidCron(expression: string): boolean {
    if (expression.trim().split(/\s+/).length < 5) return false;
    try {
        cronstrue.toString(expression, { locale: "fr", throwExceptionOnParseError: true });
        return true;
    } catch {
        return false;
    }
}

const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** "aujourd’hui à 20:00", "demain à 07:00", "lundi 28 décembre à 07:00". */
export function formatNextRun(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(date) - startOfDay(new Date())) / 86400000);
    const day = days === 0 ? "aujourd’hui" : days === 1 ? "demain" : dayFormat.format(date);
    return `${day} à ${timeFormat.format(date)}`;
}
