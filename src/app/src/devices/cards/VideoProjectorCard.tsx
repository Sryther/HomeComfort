import React from "react";
import { Switch, Typography } from "@mui/material";
import { Theaters } from "@mui/icons-material";

import { HomeDevice } from "../../home/homeDevices";
import DeviceCard from "./DeviceCard";
import { projectorApi } from "./api";
import { useDeviceAction, usePolling } from "./hooks";

export default function VideoProjectorCard({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    const { data: state, setData, reach, refresh } = usePolling(() => projectorApi.state(id), 10000, { topic: `/video-projector/viewsonic/${id}/state`, parse: (d) => String(d) });
    const { pending, run } = useDeviceAction(name, refresh);
    const on = state === "ON";

    const setPower = (next: boolean) => {
        setData(next ? "ON" : "OFF");
        run("power", () => (next ? projectorApi.powerOn(id) : projectorApi.powerOff(id)), {
            success: next ? "allumage en cours" : "extinction en cours",
            failure: next ? "allumer le vidéoprojecteur" : "éteindre le vidéoprojecteur",
        });
    };

    const statusText = state === undefined ? "Chargement…" : on ? "Allumé" : state === "OFF" ? "Éteint" : "État inconnu";

    return (
        <DeviceCard
            icon={<Theaters />}
            name={name}
            room={device.room}
            reach={reach}
            status={{ text: statusText, tone: state === undefined ? "neutral" : on ? "on" : "off" }}
            headerAction={state !== undefined && (
                <Switch
                    checked={on}
                    onChange={(_, next) => setPower(next)}
                    disabled={pending === "power"}
                    slotProps={{ input: { "aria-label": on ? `Éteindre ${name}` : `Allumer ${name}` } }}
                />
            )}
            details={{
                resource: { path: "video-projector/viewsonic", id, name },
                information: [["Port série", data.serialPortPath]],
            }}
        >
            {pending === "power" && (
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    Le vidéoprojecteur met environ 30 secondes à s’allumer ou à s’éteindre.
                </Typography>
            )}
        </DeviceCard>
    );
}
