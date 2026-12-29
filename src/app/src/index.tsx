import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './app/App';
import { ThemeProvider, CssBaseline } from "@mui/material";
import { theme } from "./theme";

const container = document.getElementById('root');
const root = createRoot(container!);

root.render(
    // "system" by default: the theme of the phone or the tablet; the choice is kept (see DisplayMenu).
    <ThemeProvider theme={theme} defaultMode="system">
        <CssBaseline />
        <App />
    </ThemeProvider>
);
