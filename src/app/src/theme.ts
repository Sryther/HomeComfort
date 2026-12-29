import type React from "react";
import { createTheme } from "@mui/material/styles";

/**
 * Design tokens: the radii, the sizes and the colors with a meaning, named
 * once here and used by name in the components (no "16px" or rgba(…) there),
 * so that the screens stay regular and that the light theme follows.
 */
export const RADIUS = {
    /** Small marks: progress bars, chips. */
    sm: "8px",
    /** Controls and tiles inside a card: buttons, readings, list rows. */
    md: "12px",
    /** Cards. */
    lg: "16px",
    /** Dialogs and sheets. */
    xl: "20px",
    round: "50%",
} as const;

/** Minimum size of what is touched, in px (48: Material; 52: the main buttons of a card). */
export const TOUCH = { min: 48, large: 52 } as const;

declare module "@mui/material/styles" {
    interface Palette {
        /** Backgrounds a little apart from the card: readings, tiles, list rows. */
        surface: { subtle: string; muted: string };
        /** The primary color, light: what is on, selected. */
        accent: { soft: string; border: string };
        /** The warning color, light: a running mode, a device that does not answer. */
        warningSoft: string;
    }
    interface PaletteOptions {
        surface?: { subtle: string; muted: string };
        accent?: { soft: string; border: string };
        warningSoft?: string;
    }
    interface TypographyVariants {
        /** A value read at a glance: a temperature, a level. */
        value: React.CSSProperties;
        /** The name of a device on its card. */
        cardTitle: React.CSSProperties;
    }
    interface TypographyVariantsOptions {
        value?: React.CSSProperties;
        cardTitle?: React.CSSProperties;
    }
}

declare module "@mui/material/Button" {
    interface ButtonPropsVariantOverrides {
        /**
         * Light background, primary text: the main button of a card. Calmer
         * than "contained", kept for the main action of a page (Lancer, Ajouter).
         */
        tonal: true;
    }
}

declare module "@mui/material/Typography" {
    interface TypographyPropsVariantOverrides {
        value: true;
        cardTitle: true;
    }
}

const FONT = ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"].join(",");

/** The background of the page, also given to the browser (theme-color). */
export const PAGE_BACKGROUND = { light: "#F3F5F9", dark: "#0B1220" } as const;

export const theme = createTheme({
    // The colors are CSS variables: the theme changes without rendering again, and without a flash at load.
    cssVariables: { colorSchemeSelector: "data-helix-mode" },
    colorSchemes: {
        dark: {
            palette: {
                primary: { main: "#38BDF8" },
                secondary: { main: "#A78BFA" },
                background: { default: PAGE_BACKGROUND.dark, paper: "#0F172A" },
                // 7.8:1 and 14:1 on the cards (WCAG AA: 4.5:1).
                text: { primary: "#E5E7EB", secondary: "#A3ACB9" },
                divider: "rgba(255,255,255,0.09)",
                surface: { subtle: "rgba(255,255,255,0.04)", muted: "rgba(255,255,255,0.07)" },
                accent: { soft: "rgba(56,189,248,0.16)", border: "rgba(56,189,248,0.35)" },
                warningSoft: "rgba(255,167,38,0.14)",
            },
        },
        light: {
            palette: {
                // Darker than in the dark theme: 5.9:1 on white, for the text and the outlines.
                primary: { main: "#0369A1" },
                secondary: { main: "#6D28D9" },
                background: { default: PAGE_BACKGROUND.light, paper: "#FFFFFF" },
                text: { primary: "#0F172A", secondary: "#475569" },
                divider: "rgba(15,23,42,0.12)",
                // Readable as text on white (5:1), unlike the default orange.
                warning: { main: "#B45309" },
                surface: { subtle: "rgba(15,23,42,0.03)", muted: "rgba(15,23,42,0.06)" },
                accent: { soft: "rgba(3,105,161,0.10)", border: "rgba(3,105,161,0.35)" },
                warningSoft: "rgba(180,83,9,0.10)",
            },
        },
    },
    shape: { borderRadius: 14 },
    typography: {
        fontFamily: FONT,
        h5: { fontWeight: 700, letterSpacing: -0.3 },
        h6: { fontWeight: 700 },
        subtitle1: { fontWeight: 600 },
        button: { textTransform: "none", fontWeight: 600 },
        value: { fontFamily: FONT, fontSize: "2.25rem", fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: "tabular-nums" },
        cardTitle: { fontFamily: FONT, fontSize: "0.95rem", fontWeight: 600, lineHeight: 1.3 },
    },
    components: {
        MuiCssBaseline: {
            styleOverrides: (theme) => ({
                // Keyboard: always see where the focus is.
                ":focus-visible": { outline: `2px solid ${theme.vars!.palette.primary.main}`, outlineOffset: 2 },
                "@media (prefers-reduced-motion: reduce)": {
                    "*, *::before, *::after": {
                        animationDuration: "0.01ms !important",
                        animationIterationCount: "1 !important",
                        transitionDuration: "0.01ms !important",
                        scrollBehavior: "auto !important",
                    },
                },
            }),
        },
        MuiButtonBase: {
            styleOverrides: {
                root: ({ theme }) => ({
                    "&.Mui-focusVisible": { outline: `2px solid ${theme.vars!.palette.primary.main}`, outlineOffset: 2 },
                }),
            },
        },
        MuiContainer: {
            styleOverrides: {
                root: { paddingTop: 16, paddingBottom: 24 },
            },
        },
        MuiCard: {
            styleOverrides: {
                root: ({ theme }) => ({
                    borderRadius: RADIUS.lg,
                    border: `1px solid ${theme.vars!.palette.divider}`,
                    boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
                    backgroundImage: "none",
                    ...theme.applyStyles("light", { boxShadow: "0 1px 3px rgba(15,23,42,0.06)" }),
                }),
            },
        },
        MuiButton: {
            styleOverrides: {
                root: {
                    borderRadius: RADIUS.md,
                    paddingLeft: 14,
                    paddingRight: 14,
                },
            },
            variants: [
                {
                    props: { variant: "tonal" },
                    style: ({ theme }) => ({
                        color: theme.vars!.palette.primary.main,
                        backgroundColor: theme.vars!.palette.accent.soft,
                        border: "1px solid transparent",
                        "&:hover": { backgroundColor: theme.vars!.palette.accent.border },
                        "&.Mui-disabled": { color: theme.vars!.palette.action.disabled, backgroundColor: theme.vars!.palette.action.disabledBackground },
                    }),
                },
            ],
        },
        MuiDialog: {
            styleOverrides: {
                paper: ({ theme }) => ({
                    borderRadius: RADIUS.xl,
                    border: `1px solid ${theme.vars!.palette.divider}`,
                    backgroundImage: "none",
                }),
            },
        },
        MuiTextField: {
            defaultProps: { size: "small" },
        },
        MuiChip: {
            styleOverrides: {
                root: { borderRadius: 10 },
            },
        },
    },
});
