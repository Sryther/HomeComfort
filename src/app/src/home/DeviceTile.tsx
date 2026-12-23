import React from "react";

import AirDaikinComponent from "../devices/air/AirDaikinComponent";
import LightComponent from "../devices/light/hue/LightComponent";
import NetworkEndpointComponent from "../devices/network/NetworkEndpointComponent";
import ProjectionScreenLumeneComponent from "../devices/projection-screen/ProjectionScreenLumeneComponent";
import VideoProjectorViewsonicComponent from "../devices/video-projector/VideoProjectorViewsonicComponent";
import CleaningRoborockComponent from "../devices/cleaning/CleaningRoborockComponent";
import { HomeDevice } from "./homeDevices";

/** The card of a device, according to its type. */
export default function DeviceTile({ device }: { device: HomeDevice }) {
    const { id, name, data } = device;
    switch (device.kind) {
        case "air":
            return <AirDaikinComponent id={id} name={name} ip4={data.ip4} ip6={data.ip6} />;
        case "light":
            return <LightComponent id={id} idBridge={device.bridgeId!} name={name} productname={data.productname} />;
        case "computer":
            return <NetworkEndpointComponent id={id} name={name} ip={data.ip6 || data.ip4} />;
        case "screen":
            return <ProjectionScreenLumeneComponent id={id} name={name} path={data.serialPortPath} />;
        case "projector":
            return <VideoProjectorViewsonicComponent id={id} name={name} path={data.serialPortPath} />;
        case "vacuum":
            return <CleaningRoborockComponent id={id} name={name} ip={data.ip} />;
    }
}
