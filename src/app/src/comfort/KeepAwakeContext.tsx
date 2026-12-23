import React, { createContext, useContext } from "react";
import { FormControlLabel, Switch, Tooltip } from "@mui/material";

import { useKeepAwake } from "./keepAwake";

const KeepAwakeContext = createContext<{ enabled: boolean; toggle: (next: boolean) => void }>({ enabled: false, toggle: () => undefined });

/** Keeps the screen on across pages, once asked. */
export function KeepAwakeProvider({ children }: { children: React.ReactNode }) {
    const value = useKeepAwake();
    return <KeepAwakeContext.Provider value={value}>{children}</KeepAwakeContext.Provider>;
}

/** The switch "Écran toujours allumé". */
export function KeepAwakeSwitch() {
    const { enabled, toggle } = useContext(KeepAwakeContext);
    return (
        <Tooltip title="Pour une tablette fixée au mur : l’écran ne se met pas en veille tant que Helix est affiché.">
            <FormControlLabel
                control={<Switch checked={enabled} onChange={(_, checked) => toggle(checked)} />}
                label="Écran toujours allumé"
                sx={{ mr: 0, "& .MuiFormControlLabel-label": { fontSize: 15 } }}
            />
        </Tooltip>
    );
}
