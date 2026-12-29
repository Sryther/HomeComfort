import React from "react";
import { useMediaQuery } from "@mui/material";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import { useResolvedMode, useThemeColorMeta } from "../ui/display/colorMode";
import { BOTTOM_NAVIGATION_HEIGHT } from "../app/AppShell";

/**
 * The short messages after an action ("Clim salon : allumée"). One container
 * only: two showed every message twice. On phones and portrait tablets, at the
 * bottom above the tab bar, where the thumb is and the header stays visible.
 */
export default function Toasts() {
    const mode = useResolvedMode();
    useThemeColorMeta();
    // Same rule as the navigation: the side rail in landscape on wide screens, the tab bar otherwise.
    const tabBar = !useMediaQuery("(min-width: 900px) and (orientation: landscape)");
    return (
        <ToastContainer
            position={tabBar ? "bottom-center" : "top-right"}
            autoClose={4000}
            limit={3}
            newestOnTop={!tabBar}
            closeOnClick
            pauseOnFocusLoss
            draggable
            pauseOnHover
            theme={mode}
            style={tabBar ? { bottom: `calc(${BOTTOM_NAVIGATION_HEIGHT + 12}px + env(safe-area-inset-bottom))` } : undefined}
        />
    );
}
