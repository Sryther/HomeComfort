import React, { createContext, useContext } from "react";

import { useKeepAwake } from "./keepAwake";

const KeepAwakeContext = createContext<{ enabled: boolean; toggle: (next: boolean) => void }>({ enabled: false, toggle: () => undefined });

/** Keeps the screen on across pages, once asked (see DisplayMenu, WallPage). */
export function KeepAwakeProvider({ children }: { children: React.ReactNode }) {
    const value = useKeepAwake();
    return <KeepAwakeContext.Provider value={value}>{children}</KeepAwakeContext.Provider>;
}

/** Whether the screen is kept on, and the way to change it. */
export const useKeepAwakeSetting = () => useContext(KeepAwakeContext);
