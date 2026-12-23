import React from "react";

import AirConditionerCard from "../devices/cards/AirConditionerCard";
import LightCard from "../devices/cards/LightCard";
import ComputerCard from "../devices/cards/ComputerCard";
import ProjectionScreenCard from "../devices/cards/ProjectionScreenCard";
import VideoProjectorCard from "../devices/cards/VideoProjectorCard";
import VacuumCard from "../devices/cards/VacuumCard";
import { HomeDevice } from "./homeDevices";

/** The card of a device, according to its type. */
export default function DeviceTile({ device }: { device: HomeDevice }) {
    switch (device.kind) {
        case "air": return <AirConditionerCard device={device} />;
        case "light": return <LightCard device={device} />;
        case "computer": return <ComputerCard device={device} />;
        case "screen": return <ProjectionScreenCard device={device} />;
        case "projector": return <VideoProjectorCard device={device} />;
        case "vacuum": return <VacuumCard device={device} />;
    }
}
