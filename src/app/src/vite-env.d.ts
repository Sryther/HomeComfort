/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Base URL of the Helix server (defaults to the origin of the page). */
    readonly VITE_API_HOST?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
