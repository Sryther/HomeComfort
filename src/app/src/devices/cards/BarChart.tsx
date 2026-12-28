import React from "react";
import { Box, Stack, Tooltip, Typography } from "@mui/material";

/**
 * A small bar chart without a library: grouped or stacked bars, one axis,
 * two recessive grid lines, a legend for two series or more, and the values of
 * a column on hover, touch or focus (the whole column is the target).
 */

export interface BarSeries {
    key: string;
    label: string;
    color: string;
}

export interface BarChartProps {
    /** Short labels under the bars. */
    categories: string[];
    /** Full names, for the values shown on hover ("lundi 22 décembre"). */
    names?: string[];
    series: BarSeries[];
    /** values[series][category]; null: no value (e.g. a month to come). */
    values: (number | null)[][];
    stacked?: boolean;
    unit: string;
    height?: number;
    /** One label every n categories (24 hours: every 3). */
    labelEvery?: number;
    label: string;
    format?: (value: number) => string;
}

const defaultFormat = (value: number) => value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 });

/** A round top for the scale: 1, 2, 2.5, 5 × 10^n. */
function niceMax(value: number): number {
    if (value <= 0) return 1;
    const power = 10 ** Math.floor(Math.log10(value));
    for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= value) return step * power;
    return 10 * power;
}

export default function BarChart({ categories, names, series, values, stacked, unit, height = 120, labelEvery = 1, label, format = defaultFormat }: BarChartProps) {
    const totals = categories.map((_, c) => series.reduce((sum, _s, s) => sum + (values[s][c] ?? 0), 0));
    const peak = stacked ? Math.max(0, ...totals) : Math.max(0, ...values.flat().map((v) => v ?? 0));
    const max = niceMax(peak);
    const scale = (value: number) => (value / max) * height;

    return (
        <Box role="group" aria-label={label}>
            {series.length > 1 && (
                <Stack direction="row" spacing={2} sx={{ mb: 1 }} aria-hidden>
                    {series.map((s) => (
                        <Stack key={s.key} direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                            <Box sx={{ width: 10, height: 10, borderRadius: "3px", bgcolor: s.color }} />
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>{s.label}</Typography>
                        </Stack>
                    ))}
                </Stack>
            )}
            <Box sx={{ display: "flex", gap: 1 }}>
                {/* Axis: the top and the middle of the scale. */}
                <Box sx={{ position: "relative", width: 34, height, flexShrink: 0 }} aria-hidden>
                    {[max, max / 2].map((v) => (
                        <Typography key={v} variant="caption" sx={{ position: "absolute", right: 0, top: height - scale(v) - 8, color: "text.secondary", fontSize: 11, lineHeight: "16px" }}>
                            {format(v)}
                        </Typography>
                    ))}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ position: "relative", height, display: "flex", alignItems: "flex-end", borderBottom: 1, borderColor: "divider" }}>
                        {[max, max / 2].map((v) => (
                            <Box key={v} aria-hidden sx={{ position: "absolute", left: 0, right: 0, bottom: scale(v), borderTop: "1px dashed", borderColor: "rgba(255,255,255,0.08)", pointerEvents: "none" }} />
                        ))}
                        {categories.map((category, c) => {
                            const present = series.map((s, i) => ({ s, value: values[i][c] })).filter((x) => x.value !== null);
                            const name = names?.[c] ?? category;
                            const description = present.length === 0
                                ? `${name} : pas de valeur`
                                : `${name} : ${present.map((x) => `${series.length > 1 ? `${x.s.label} ` : ""}${format(x.value!)} ${unit}`).join(", ")}`;
                            return (
                                <Tooltip
                                    key={category + c}
                                    title={
                                        <Box>
                                            <Typography variant="caption" sx={{ display: "block", fontWeight: 600 }}>{name}</Typography>
                                            {present.length === 0 ? <Typography variant="caption">Pas de valeur</Typography> : present.map((x) => (
                                                <Stack key={x.s.key} direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                                                    {series.length > 1 && <Box sx={{ width: 8, height: 8, borderRadius: "2px", bgcolor: x.s.color }} />}
                                                    <Typography variant="caption">{series.length > 1 ? `${x.s.label} : ` : ""}{format(x.value!)} {unit}</Typography>
                                                </Stack>
                                            ))}
                                        </Box>
                                    }
                                    enterTouchDelay={0}
                                    leaveTouchDelay={3000}
                                    arrow
                                >
                                    <Box
                                        tabIndex={0}
                                        role="img"
                                        aria-label={description}
                                        sx={{
                                            flex: 1, minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center",
                                            gap: "2px", px: categories.length > 12 ? "1px" : "3px", cursor: "default", outline: "none",
                                            "&:hover, &:focus-visible": { bgcolor: "rgba(255,255,255,0.05)" },
                                            ...(stacked ? { flexDirection: "column-reverse", alignItems: "stretch", justifyContent: "flex-start" } : {}),
                                        }}
                                    >
                                        {stacked
                                            ? (() => {
                                                const segments = series.map((s, i) => ({ s, value: values[i][c] ?? 0 })).filter((x) => x.value > 0);
                                                return segments.map((x, k) => (
                                                    <Box key={x.s.key} sx={{
                                                        height: Math.max(2, scale(x.value) - (k < segments.length - 1 ? 2 : 0)),
                                                        bgcolor: x.s.color,
                                                        // The top of the column is rounded; a 2 px gap between the segments.
                                                        borderRadius: k === segments.length - 1 ? "4px 4px 0 0" : 0,
                                                        mt: k < segments.length - 1 ? "2px" : 0,
                                                        mx: "auto", width: "100%", maxWidth: 22,
                                                    }} />
                                                ));
                                            })()
                                            : series.map((s, i) => {
                                                const value = values[i][c];
                                                if (value === null || value <= 0) return <Box key={s.key} sx={{ flex: 1, maxWidth: 22 }} />;
                                                return <Box key={s.key} sx={{ flex: 1, maxWidth: 22, height: Math.max(2, scale(value)), bgcolor: s.color, borderRadius: "4px 4px 0 0" }} />;
                                            })}
                                    </Box>
                                </Tooltip>
                            );
                        })}
                    </Box>
                    <Box sx={{ display: "flex", mt: 0.5 }} aria-hidden>
                        {categories.map((category, c) => (
                            <Typography key={category + c} variant="caption" sx={{ flex: 1, minWidth: 0, textAlign: "center", color: "text.secondary", fontSize: 11, whiteSpace: "nowrap", overflow: "visible" }}>
                                {c % labelEvery === 0 ? category : ""}
                            </Typography>
                        ))}
                    </Box>
                </Box>
            </Box>
        </Box>
    );
}
