import Serial from "../../serial/Serial";
import { ProjectorInformation, ProjectorModelInfo, VideoProjector } from "../VideoProjector";

/** The serial commands of a model (bytes), and the answers to the state request (hex). */
export interface ViewSonicCodes {
    baudRate: number;
    on: number[];
    off: number[];
    state: number[];
    stateOn: string;
    stateOff: string;
}

/** ViewSonic projectors, driven by their RS-232 port (through a USB adapter on the server). */
export abstract class ViewSonicProjector extends VideoProjector {
    protected abstract readonly codes: ViewSonicCodes;

    constructor(name: string, readonly serialPortPath: string) {
        super(name);
    }

    protected static infoOf(model: string, label: string, transitionSeconds = 30): ProjectorModelInfo {
        return {
            brand: "viewsonic",
            brandLabel: "ViewSonic",
            model,
            label,
            connection: "serial",
            // Its answer only says on or off.
            capabilities: { detailedPower: false, sources: false, mute: false },
            transitionSeconds,
        };
    }

    async powerOn(): Promise<void> {
        await Serial.write(this.serialPortPath, this.codes.baudRate, this.codes.on);
    }

    async powerOff(): Promise<void> {
        await Serial.write(this.serialPortPath, this.codes.baudRate, this.codes.off);
    }

    async information(): Promise<ProjectorInformation> {
        const answer = await Serial.read(this.serialPortPath, this.codes.baudRate, this.codes.state);
        const power = answer === this.codes.stateOn ? "on" : answer === this.codes.stateOff ? "off" : "unknown";
        return this.base(power);
    }
}
