import React, { useState } from "react";
import { Button, Stack } from "@mui/material";
import { ArrowDownward, ArrowUpward, Fullscreen } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { screenApi } from "./api";
import { useDeviceAction } from "./hooks";

/** The screen does not report its position: the last order given is shown. */
export default function ProjectionScreenCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { pending, run } = useDeviceAction(name);
    const [last, setLast] = useState<"down" | "up" | null>(null);

    const move = async (direction: "down" | "up") => {
        const ok = await run(direction, () => (direction === "down" ? screenApi.down(id) : screenApi.up(id)), {
            success: direction === "down" ? "descente lancée" : "montée lancée",
            failure: direction === "down" ? "descendre l’écran" : "monter l’écran",
        });
        if (ok) setLast(direction);
    };

    return (
        <DeviceCard
            actions={
                <Stack direction="row" spacing={1.5}>
                    <Button variant={last === "down" ? "outlined" : "contained"} size="large" startIcon={<ArrowDownward />} onClick={() => move("down")} disabled={pending !== null} fullWidth sx={{ minHeight: 52 }}>
                        Descendre
                    </Button>
                    <Button variant={last === "down" ? "contained" : "outlined"} size="large" startIcon={<ArrowUpward />} onClick={() => move("up")} disabled={pending !== null} fullWidth sx={{ minHeight: 52 }}>
                        Monter
                    </Button>
                </Stack>
            }
            icon={<Fullscreen />}
            name={name}
            room={device.room}
            reach="online"
            status={{ text: last === "down" ? "Descendu" : last === "up" ? "Remonté" : "Prêt", tone: last === "down" ? "on" : "neutral" }}
            details={{
                resource: { path: "projection-screen/lumene", id, name },
                information: [["Port série", data.serialPortPath]],
            }}
        />
    );
}
