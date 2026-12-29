import React, { useState } from "react";
import {
    Box, Button, Divider, FormControlLabel, IconButton, ListItemIcon, ListItemText, MenuItem, MenuList, Popover, Switch,
    ToggleButton, ToggleButtonGroup, Tooltip, Typography, useMediaQuery,
} from "@mui/material";
import { useColorScheme, useTheme } from "@mui/material/styles";
import { DarkMode, LightMode, Monitor, SettingsBrightness, Tablet } from "@mui/icons-material";
import { useNavigate } from "react-router";

import { useKeepAwakeSetting } from "../../comfort/KeepAwakeContext";

type Mode = "system" | "light" | "dark";

/**
 * "Affichage": the theme (the system's, light or dark), the screen kept on,
 * and the wall tablet mode. One button in the header instead of three controls.
 */
export default function DisplayMenu() {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { mode, setMode } = useColorScheme();
    const { enabled: keepAwake, toggle: setKeepAwake } = useKeepAwakeSetting();
    const navigate = useNavigate();
    // Phones: an icon, so that the buttons of the header stay on one line.
    const phone = useMediaQuery(useTheme().breakpoints.down("sm"));
    const open = (event: React.MouseEvent<HTMLElement>) => setAnchor(event.currentTarget);

    return (
        <>
            {phone ? (
                <Tooltip title="Affichage">
                    <IconButton onClick={open} aria-label="Affichage" aria-haspopup="dialog" aria-expanded={anchor !== null}
                                sx={{ width: 40, height: 40, border: 1, borderColor: "divider", color: "primary.main" }}>
                        <SettingsBrightness />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="outlined" startIcon={<SettingsBrightness />} onClick={open}
                        aria-haspopup="dialog" aria-expanded={anchor !== null} sx={{ minHeight: 40 }}>
                    Affichage
                </Button>
            )}
            <Popover
                open={anchor !== null}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                slotProps={{ paper: { sx: { width: 320, maxWidth: "calc(100vw - 32px)", mt: 1, backgroundImage: "none" }, role: "dialog", "aria-label": "Affichage" } as any }}
            >
                <Box sx={{ p: 2 }}>
                    <Typography variant="subtitle2" id="display-theme" sx={{ mb: 1 }}>Thème</Typography>
                    <ToggleButtonGroup
                        exclusive
                        fullWidth
                        color="primary"
                        value={(mode ?? "system") as Mode}
                        onChange={(_, next: Mode | null) => next && setMode(next)}
                        aria-labelledby="display-theme"
                        size="small"
                        sx={{ "& .MuiToggleButton-root": { gap: 0.75, minHeight: 44 } }}
                    >
                        <ToggleButton value="system"><Monitor fontSize="small" />Système</ToggleButton>
                        <ToggleButton value="light"><LightMode fontSize="small" />Clair</ToggleButton>
                        <ToggleButton value="dark"><DarkMode fontSize="small" />Sombre</ToggleButton>
                    </ToggleButtonGroup>
                    <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.75 }}>
                        « Système » suit le réglage du téléphone ou de la tablette.
                    </Typography>

                    <Divider sx={{ my: 2 }} />

                    <FormControlLabel
                        control={<Switch checked={keepAwake} onChange={(_, checked) => setKeepAwake(checked)} />}
                        label={<Box><Typography variant="body2">Écran toujours allumé</Typography><Typography variant="caption" sx={{ color: "text.secondary" }}>L’écran ne se met pas en veille tant que Helix est affiché.</Typography></Box>}
                        sx={{ m: 0, alignItems: "flex-start", gap: 1, "& .MuiSwitch-root": { mt: -0.5 } }}
                    />
                </Box>
                <Divider />
                <MenuList dense={false} sx={{ py: 0.5 }}>
                    <MenuItem onClick={() => {
                        setAnchor(null);
                        // Full screen needs this touch: asked here, not by the page.
                        document.documentElement.requestFullscreen?.().catch(() => undefined);
                        navigate("/wall");
                    }} sx={{ minHeight: 52, whiteSpace: "normal" }}>
                        <ListItemIcon><Tablet /></ListItemIcon>
                        <ListItemText primary="Mode tablette murale" secondary="Plein écran : l’heure, les routines, vos pièces" />
                    </MenuItem>
                </MenuList>
            </Popover>
        </>
    );
}
