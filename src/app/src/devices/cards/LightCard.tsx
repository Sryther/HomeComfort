import React, { useEffect, useState } from "react";
import { Box, Slider, Stack, Switch, Typography } from "@mui/material";
import { Brightness4, Brightness7, Lightbulb } from "@mui/icons-material";
import { HslColor, HslColorPicker } from "react-colorful";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard, { SettingsSection } from "./DeviceCard";
import { lightApi } from "./api";
import { useDebouncedSender, useDeviceAction, usePolling } from "./hooks";

/** Steps of the brightness slider, in percent. */
const BRIGHTNESS_STEP = 5;

/** Hue reports a brightness from 1 to 254; the API sets it in percent. */
const toPercent = (bri: number | undefined): number => Math.max(1, Math.round(((bri ?? 0) / 254) * 100));

export default function LightCard({ device }: { device: HomeDevice }) {
    const { id, name, data, bridgeId } = device;
    const { data: state, setData, reach, refresh } = usePolling(() => lightApi.state(bridgeId!, id), 5000, { topic: `/light/hue/bridge/${bridgeId}/light/${id}/state` });
    const { pending, run } = useDeviceAction(name, refresh);
    const on = state?.on === true;
    const unreachable = state && state.reachable === false;

    const [brightness, setBrightness] = useState<number | null>(null);
    useEffect(() => { setBrightness(null); }, [state?.bri]);
    const shownBrightness = brightness ?? toPercent(state?.bri);
    const sendBrightness = useDebouncedSender<number>((value) => {
        run("brightness", () => lightApi.setState(bridgeId!, id, { power: "on", brightness: value }), { failure: "changer la luminosité" });
    }, 400);

    const [color, setColor] = useState<HslColor>({ h: 40, s: 80, l: 60 });
    const sendColor = useDebouncedSender<HslColor>((value) => {
        run("color", () => lightApi.setState(bridgeId!, id, { color: { hue: value.h, saturation: value.s, brightness: value.l } }), { failure: "changer la couleur" });
    }, 300);

    const setPower = (next: boolean) => {
        setData((current: any) => current && { ...current, on: next });
        run("power", () => lightApi.setState(bridgeId!, id, { power: next ? "on" : "off" }), {
            failure: next ? "allumer la lumière" : "éteindre la lumière",
        });
    };

    const statusText = !state ? "Chargement…" : unreachable ? "Hors tension" : on ? `Allumée · ${shownBrightness} %` : "Éteinte";

    return (
        <DeviceCard
            busy={pending !== null}
            actions={state && (
                <Box>
                    <Typography variant="body2" id={`brightness-${id}`} sx={{ color: "text.secondary", mb: 0.5 }}>Luminosité</Typography>
                    {/* Room around the slider: its thumb goes past the ends of the track. */}
                    <Stack direction="row" spacing={3} sx={{ alignItems: "center" }}>
                        <Brightness4 sx={{ color: "text.secondary" }} aria-hidden />
                        <Slider
                            value={on ? Math.round(shownBrightness / BRIGHTNESS_STEP) * BRIGHTNESS_STEP : 0}
                            min={0}
                            max={100}
                            step={BRIGHTNESS_STEP}
                            valueLabelDisplay="auto"
                            valueLabelFormat={(value) => `${value} %`}
                            aria-labelledby={`brightness-${id}`}
                            onChange={(_, value) => {
                                const next = Math.max(BRIGHTNESS_STEP, value as number);
                                setBrightness(next);
                                if (!on) setData((current: any) => current && { ...current, on: true });
                                sendBrightness(next);
                            }}
                            sx={{ "& .MuiSlider-thumb": { width: 24, height: 24 }, py: 2 }}
                        />
                        <Brightness7 sx={{ color: "text.secondary" }} aria-hidden />
                    </Stack>
                </Box>
            )}
            icon={<Lightbulb />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: !state ? "neutral" : unreachable ? "offline" : on ? "on" : "off" }}
            headerAction={state && (
                <Switch
                    checked={on}
                    onChange={(_, next) => setPower(next)}
                    disabled={pending === "power"}
                    slotProps={{ input: { "aria-label": on ? `Éteindre ${name}` : `Allumer ${name}` } }}
                />
            )}
            details={{
                resource: { path: `light/hue/bridge/${bridgeId}/light`, id, name },
                information: [["Produit", data.productname], ["Numéro Hue", data.idHue]],
                settings: state && (
                    <SettingsSection title="Couleur" description="Pour les ampoules de couleur : la lumière change dès que vous déplacez le curseur.">
                        <Box sx={{ "& .react-colorful": { width: "100%", maxWidth: 320, height: 220 }, "& .react-colorful__pointer": { width: 32, height: 32 } }}>
                            <HslColorPicker color={color} onChange={(value) => { setColor(value); sendColor(value); }} />
                        </Box>
                    </SettingsSection>
                ),
            }}
        >
        </DeviceCard>
    );
}
