import React, { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Collapse, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";

import { airApi, AirConsumption as Consumption, errorMessage } from "./api";
import BarChart from "./BarChart";
import { RADIUS } from "../../theme";

/** Colours of the series (validated for the dark surface): cooling blue, heating orange, last year grey. */
const COOL = "#338ced";
const HEAT = "#e76624";
const THIS_YEAR = "#338ced";
const LAST_YEAR = "#6b7280";

const kWh = (value: number) => `${value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 })}\u00a0kWh`;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTH_NAMES = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const dayOf = (iso: string) => new Date(`${iso}T12:00:00`);
const shortDay = new Intl.DateTimeFormat("fr", { weekday: "short" });
const longDay = new Intl.DateTimeFormat("fr", { weekday: "long", day: "numeric", month: "long" });

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
    return (
        <Box sx={{ flex: "1 1 120px", minWidth: 0, p: 1.5, borderRadius: RADIUS.md, bgcolor: "surface.subtle" }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>{label}</Typography>
            <Typography variant="h6" component="p" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{value}</Typography>
            {detail && <Typography variant="caption" sx={{ color: "text.secondary" }}>{detail}</Typography>}
        </Box>
    );
}

function Chart({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>{title}</Typography>
            {children}
        </Box>
    );
}

/**
 * The electricity used by the air conditioner, as its Wi-Fi adapter counts it:
 * the last 7 days, today hour by hour (heating and cooling), and month by
 * month against the previous year.
 */
export default function AirConsumption({ id }: { id: string }) {
    const [data, setData] = useState<Consumption | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [table, setTable] = useState(false);

    useEffect(() => {
        let alive = true;
        airApi.consumption(id)
            .then((result) => { if (alive) setData(result); })
            .catch((e) => { if (alive) setError(errorMessage(e, "Impossible de lire la consommation.")); });
        return () => { alive = false; };
    }, [id]);

    if (error) return <Alert severity="warning">{error}</Alert>;
    if (!data) {
        return <Stack direction="row" spacing={1} sx={{ alignItems: "center", color: "text.secondary" }}><CircularProgress size={16} /><Typography variant="body2">Lecture des compteurs…</Typography></Stack>;
    }

    const days = data.days ?? [];
    const today = days[days.length - 1];
    const hours = data.hours?.today ?? [];
    const hasHours = hours.some((h) => h.heat > 0 || h.cool > 0);
    const month = new Date(data.readAt).getMonth();
    // The months to come are not counted yet.
    const thisYear = (data.months?.thisYear ?? []).map((v, m) => (m <= month ? v : null));
    const previousYear = data.months?.previousYear ?? [];
    const yearSoFar = sum(thisYear.filter((v): v is number => v !== null));
    const lastYearSoFar = sum(previousYear.slice(0, month + 1));
    const compared = lastYearSoFar > 0 ? Math.round(((yearSoFar - lastYearSoFar) / lastYearSoFar) * 100) : null;
    const nothing = !days.length && !data.months && !hasHours;

    if (nothing) {
        return (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                Le module Wi-Fi ne donne pas de consommation. Certains modules ne la comptent que s’ils connaissent la date, c’est-à-dire une fois reliés au cloud Daikin.
            </Typography>
        );
    }

    return (
        <Stack spacing={2.5}>
            <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                {today && <Stat label="Aujourd’hui" value={kWh(today.kWh)} detail={data.todayRuntime ? `${Math.floor(data.todayRuntime / 60)} h ${String(data.todayRuntime % 60).padStart(2, "0")} de marche` : undefined} />}
                {days.length > 0 && <Stat label="7 derniers jours" value={kWh(sum(days.map((d) => d.kWh)))} />}
                {data.months && <Stat label={`Depuis janvier ${data.months.year}`} value={kWh(yearSoFar)}
                    detail={compared === null ? undefined : `${compared > 0 ? "+" : compared < 0 ? "−" : ""}${Math.abs(compared)}\u00a0% par rapport à ${data.months.year - 1}`} />}
            </Stack>

            {days.length > 0 && (
                <Chart title="7 derniers jours">
                    <BarChart
                        label="Consommation des 7 derniers jours"
                        categories={days.map((d, i) => (i === days.length - 1 ? "auj." : shortDay.format(dayOf(d.date))))}
                        names={days.map((d) => longDay.format(dayOf(d.date)))}
                        series={[{ key: "total", label: "Consommation", color: COOL }]}
                        values={[days.map((d) => d.kWh)]}
                        unit="kWh"
                    />
                </Chart>
            )}

            {hasHours && (
                <Chart title="Aujourd’hui, heure par heure">
                    <BarChart
                        label="Consommation d’aujourd’hui heure par heure, chauffage et froid"
                        categories={hours.map((h) => `${h.hour}h`)}
                        names={hours.map((h) => `De ${h.hour} h à ${h.hour + 1} h`)}
                        series={[{ key: "heat", label: "Chauffage", color: HEAT }, { key: "cool", label: "Froid", color: COOL }]}
                        values={[hours.map((h) => h.heat), hours.map((h) => h.cool)]}
                        stacked
                        labelEvery={6}
                        unit="kWh"
                        height={96}
                    />
                </Chart>
            )}

            {data.months && (
                <Chart title="Par mois">
                    <BarChart
                        label={`Consommation par mois, ${data.months.year} et ${data.months.year - 1}`}
                        categories={MONTHS.map((m) => m[0].toUpperCase())}
                        names={MONTH_NAMES}
                        series={[{ key: "this", label: String(data.months.year), color: THIS_YEAR }, { key: "last", label: String(data.months.year - 1), color: LAST_YEAR }]}
                        values={[thisYear, previousYear.map((v) => v)]}
                        unit="kWh"
                    />
                </Chart>
            )}

            <Box>
                <Button size="small" onClick={() => setTable((t) => !t)} aria-expanded={table}>{table ? "Masquer les valeurs" : "Afficher les valeurs"}</Button>
                <Collapse in={table} unmountOnExit>
                    {days.length > 0 && (
                        <Table size="small" aria-label="Consommation des 7 derniers jours" sx={{ mt: 1 }}>
                            <TableHead><TableRow><TableCell>Jour</TableCell><TableCell align="right">kWh</TableCell></TableRow></TableHead>
                            <TableBody>
                                {days.map((d) => <TableRow key={d.date}><TableCell>{longDay.format(dayOf(d.date))}</TableCell><TableCell align="right">{d.kWh.toLocaleString("fr-FR")}</TableCell></TableRow>)}
                            </TableBody>
                        </Table>
                    )}
                    {data.months && (
                        <Table size="small" aria-label="Consommation par mois" sx={{ mt: 2 }}>
                            <TableHead><TableRow><TableCell>Mois</TableCell><TableCell align="right">{data.months.year}</TableCell><TableCell align="right">{data.months.year - 1}</TableCell></TableRow></TableHead>
                            <TableBody>
                                {MONTH_NAMES.map((name, m) => (
                                    <TableRow key={name}>
                                        <TableCell>{name}</TableCell>
                                        <TableCell align="right">{thisYear[m] === null ? "—" : thisYear[m]!.toLocaleString("fr-FR")}</TableCell>
                                        <TableCell align="right">{previousYear[m]?.toLocaleString("fr-FR") ?? "—"}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Collapse>
            </Box>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                Compté par le module Wi-Fi du climatiseur, relu toutes les 10 minutes au plus.
            </Typography>
        </Stack>
    );
}
