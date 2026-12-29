import { useEffect } from "react";
import { useColorScheme } from "@mui/material/styles";

import { PAGE_BACKGROUND } from "../../theme";

/** The theme shown: the one chosen, or the system's. */
export function useResolvedMode(): "light" | "dark" {
    const { mode, systemMode } = useColorScheme();
    const resolved = mode === "system" ? systemMode : mode;
    return resolved === "light" ? "light" : "dark";
}

/** Gives the browser the color of the page (status bar of phones, title bar of installed apps). */
export function useThemeColorMeta(): void {
    const mode = useResolvedMode();
    useEffect(() => {
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", PAGE_BACKGROUND[mode]);
    }, [mode]);
}
