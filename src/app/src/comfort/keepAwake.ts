import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "helix.keepAwake";

/**
 * Keeps the screen on, for a tablet fixed on a wall. Uses the Screen Wake Lock
 * API where the browser offers it (HTTPS or localhost only); otherwise, as on
 * the home network in plain HTTP, plays a tiny silent video in a loop, which
 * browsers take as a reason not to turn the screen off.
 */
export function useKeepAwake() {
    const [enabled, setEnabled] = useState(() => localStorage.getItem(STORAGE_KEY) === "1");
    const lock = useRef<any>(null);
    const video = useRef<HTMLVideoElement | null>(null);

    const release = useCallback(() => {
        lock.current?.release?.().catch(() => undefined);
        lock.current = null;
        if (video.current) {
            video.current.pause();
            video.current.remove();
            video.current = null;
        }
    }, []);

    const acquire = useCallback(async () => {
        if (document.hidden) return;
        const wakeLock = (navigator as any).wakeLock;
        if (wakeLock && window.isSecureContext) {
            try {
                if (!lock.current || lock.current.released) lock.current = await wakeLock.request("screen");
                return;
            } catch {
                // Refused (e.g. battery saver): fall back to the video.
            }
        }
        if (!video.current) {
            const element = document.createElement("video");
            element.muted = true;
            element.loop = true;
            element.playsInline = true;
            element.setAttribute("playsinline", "");
            element.setAttribute("aria-hidden", "true");
            element.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;";
            for (const [src, type] of [["keep-awake.webm", "video/webm"], ["keep-awake.mp4", "video/mp4"]]) {
                const source = document.createElement("source");
                source.src = `${import.meta.env.BASE_URL}${src}`;
                source.type = type;
                element.appendChild(source);
            }
            document.body.appendChild(element);
            video.current = element;
        }
        video.current.play().catch(() => undefined);
    }, []);

    useEffect(() => {
        if (!enabled) {
            release();
            return;
        }
        acquire();
        // The lock is lost when the page is hidden: take it again when it comes back.
        const onVisibility = () => { if (!document.hidden) acquire(); };
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            release();
        };
    }, [enabled, acquire, release]);

    const toggle = useCallback((next: boolean) => {
        setEnabled(next);
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    }, []);

    return { enabled, toggle };
}
