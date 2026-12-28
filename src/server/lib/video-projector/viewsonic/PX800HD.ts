import { ViewSonicProjector } from "./ViewSonicProjector";

/** ViewSonic PX800HD: the commands of its RS-232 protocol, at 115200 bauds. */
export class ViewSonicPX800HD extends ViewSonicProjector {
    static readonly INFO = ViewSonicProjector.infoOf("PX800HD", "ViewSonic PX800HD");
    readonly info = ViewSonicPX800HD.INFO;

    protected readonly codes = {
        baudRate: 115200,
        on: [0x06, 0x14, 0x00, 0x04, 0x00, 0x34, 0x11, 0x00, 0x00, 0x5D],
        off: [0x06, 0x14, 0x00, 0x04, 0x00, 0x34, 0x11, 0x01, 0x00, 0x5E],
        state: [0x07, 0x14, 0x00, 0x05, 0x00, 0x34, 0x00, 0x00, 0x11, 0x00, 0x5E],
        stateOn: "051400030000000118",
        stateOff: "051400030000000017",
    };
}
