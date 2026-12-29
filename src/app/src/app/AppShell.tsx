import React from "react";
import {
    BottomNavigation,
    BottomNavigationAction,
    Box,
    Drawer,
    List,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    Paper,
    Typography,
    useMediaQuery,
} from "@mui/material";
import { EventNote, History, Home, PlaylistPlay } from "@mui/icons-material";
import { useLocation, useNavigate } from "react-router";

import logo from "../logo.png";
import ServerStatusBanner from "../comfort/ServerStatusBanner";
import { RADIUS } from "../theme";

export interface NavigationItem {
    path: string;
    label: string;
    icon: React.ReactElement;
    /** Older paths that lead to this page. */
    aliases?: string[];
}

export const NAVIGATION: NavigationItem[] = [
    { path: "/home", label: "Maison", icon: <Home />, aliases: ["/devices"] },
    { path: "/routines", label: "Routines", icon: <PlaylistPlay />, aliases: ["/scenes"] },
    { path: "/schedules", label: "Programmes", icon: <EventNote /> },
    { path: "/history", label: "Historique", icon: <History /> },
];

/** Width of the side navigation, in landscape. */
const RAIL_WIDTH = 220;

/** Height of the bottom navigation, in portrait and on phones (without the safe area). */
export const BOTTOM_NAVIGATION_HEIGHT = 64;

function currentItem(pathname: string): NavigationItem | undefined {
    return NAVIGATION.find((item) => [item.path, ...(item.aliases ?? [])].some((path) => pathname === path || pathname.startsWith(`${path}/`)));
}

/**
 * Layout of the app: a side navigation on wide landscape screens (browser,
 * tablet held horizontally), a tab bar at the bottom otherwise (tablet held
 * vertically, phone), where the thumb is.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
    return <Shell>{children}</Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
    const landscape = useMediaQuery("(min-width: 900px) and (orientation: landscape)");
    const location = useLocation();
    const navigate = useNavigate();
    const active = currentItem(location.pathname)?.path ?? false;

    if (landscape) {
        return (
            <Box sx={{ display: "flex", minHeight: "100dvh" }}>
                <Drawer
                    variant="permanent"
                    sx={{
                        width: RAIL_WIDTH,
                        flexShrink: 0,
                        "& .MuiDrawer-paper": { width: RAIL_WIDTH, boxSizing: "border-box", borderRight: 1, borderColor: "divider", backgroundImage: "none" },
                    }}
                >
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2.5, py: 3 }}>
                        {/* A white logo: dark on the light theme. */}
                        <Box component="img" src={logo} alt="" sx={(theme) => ({ width: 32, height: 32, ...theme.applyStyles("light", { filter: "invert(1) brightness(0.35)" }) })} />
                        <Typography variant="h6" component="div">Helix</Typography>
                    </Box>
                    <List component="nav" aria-label="Navigation principale" sx={{ px: 1.5 }}>
                        {NAVIGATION.map((item) => (
                            <ListItemButton
                                key={item.path}
                                selected={active === item.path}
                                onClick={() => navigate(item.path)}
                                sx={{ borderRadius: RADIUS.md, mb: 0.5, minHeight: 52 }}
                                aria-current={active === item.path ? "page" : undefined}
                            >
                                <ListItemIcon sx={{ minWidth: 44, color: active === item.path ? "primary.main" : undefined }}>{item.icon}</ListItemIcon>
                                <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: active === item.path ? 700 : 500, fontSize: 16 } } }} />
                            </ListItemButton>
                        ))}
                    </List>
                </Drawer>
                <Box component="main" sx={{ flexGrow: 1, minWidth: 0 }}><ServerStatusBanner />{children}</Box>
            </Box>
        );
    }

    return (
        <Box sx={{ minHeight: "100dvh" }}>
            <Box
                component="main"
                sx={{ pb: `calc(${BOTTOM_NAVIGATION_HEIGHT + 16}px + env(safe-area-inset-bottom))` }}
            >
                <ServerStatusBanner />
                {children}
            </Box>
            <Paper
                component="nav"
                aria-label="Navigation principale"
                elevation={8}
                sx={{
                    position: "fixed",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    zIndex: (theme) => theme.zIndex.appBar,
                    pb: "env(safe-area-inset-bottom)",
                    borderTop: 1,
                    borderColor: "divider",
                    borderRadius: 0,
                    backgroundImage: "none",
                }}
            >
                <BottomNavigation
                    showLabels
                    value={active}
                    onChange={(_, path) => navigate(path)}
                    sx={{ height: BOTTOM_NAVIGATION_HEIGHT, bgcolor: "transparent" }}
                >
                    {NAVIGATION.map((item) => (
                        <BottomNavigationAction
                            key={item.path}
                            value={item.path}
                            label={item.label}
                            icon={item.icon}
                            sx={{ minWidth: 0, "& .MuiBottomNavigationAction-label": { fontSize: 13, mt: 0.25 }, "& .MuiBottomNavigationAction-label.Mui-selected": { fontSize: 13, fontWeight: 700 } }}
                        />
                    ))}
                </BottomNavigation>
            </Paper>
        </Box>
    );
}
