import './App.css';
import {Container} from "@mui/material";
import AppShell from "./AppShell";
import React, {Component} from "react";
import { HashRouter, Routes, Route, Navigate } from "react-router";

import HomePage from "../pages/HomePage";
import Toasts from "../toasts/Toasts";
import SchedulesPage from "../pages/SchedulesPage";
import HistoryPage from "../pages/HistoryPage";
import RoutinesPage from "../pages/RoutinesPage";
import WallPage from "../pages/WallPage";
import { KeepAwakeProvider } from "../comfort/KeepAwakeContext";
import { startNotifications } from "../ui/notifications/store";

interface IAppProps {}

interface IAppState {
    snackOpen: boolean,
    snackMessage: string
}


class App extends Component<IAppProps, IAppState> {
    constructor(props: any) {
        super(props);

        this.state = {
            snackOpen: false,
            snackMessage: ""
        }
    }

    componentDidMount() {
        // End of cleaning, robot errors: shown on every page.
        startNotifications();
        // Fonts only. The viewport meta (incl. viewport-fit=cover) is defined in
        // index.html; don't re-inject it here or it overwrites that configuration.
        const $linkInter = document.createElement("link");
        const $linkIcon = document.createElement("link");
        document.head.appendChild($linkInter);
        document.head.appendChild($linkIcon);
        $linkInter.rel = "stylesheet";
        $linkInter.href = "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap";
        $linkIcon.rel = "stylesheet";
        $linkIcon.href = "https://fonts.googleapis.com/icon?family=Material+Icons";
    }

    render() {
        return (
            <div className="App">
                <Toasts />
                <HashRouter>
                    <KeepAwakeProvider>
                        <Routes>
                            {/* The wall tablet: the whole screen, without the navigation. */}
                            <Route path="/wall" element={<WallPage />} />
                            <Route path="*" element={<ShellPages />} />
                        </Routes>
                    </KeepAwakeProvider>
                </HashRouter>
            </div>
        );
    }
}

/** The pages with the navigation. */
function ShellPages() {
    return (
        <AppShell>
            <Container maxWidth="lg" sx={{ pt: { xs: 2.5, sm: 4 }, px: { xs: 2, sm: 3 }, pb: 4 }}>
                <Routes>
                    <Route path="/" element={<Navigate to="/home" replace />} />
                    <Route path="/home" element={<HomePage />} />
                    <Route path="/routines" element={<RoutinesPage />} />
                    <Route path="/schedules" element={<SchedulesPage />} />
                    <Route path="/history" element={<HistoryPage />} />
                    {/* Former paths, kept for bookmarks. */}
                    <Route path="/devices" element={<Navigate to="/home" replace />} />
                    <Route path="/scenes" element={<Navigate to="/routines" replace />} />
                    <Route path="*" element={<Navigate to="/home" replace />} />
                </Routes>
            </Container>
        </AppShell>
    );
}

export default App;
