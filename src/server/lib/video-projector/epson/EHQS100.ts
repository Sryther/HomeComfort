import { EpsonProjector } from "./EpsonProjector";

/**
 * Epson EH-QS100W / EH-QS100B (the same projector, white or black): laser,
 * super short throw, 4K PRO-UHD. Its inputs are read from the projector
 * (`SOURCELIST?`); this list is only used when it does not give them.
 */
const INPUTS = [
    { code: "30", label: "HDMI1" },
    { code: "A0", label: "HDMI2" },
];

export class EpsonEHQS100W extends EpsonProjector {
    static readonly INFO = EpsonProjector.infoOf("EH-QS100W", "Epson EH-QS100W", 30, INPUTS);
    readonly info = EpsonEHQS100W.INFO;
    protected readonly defaultSources = INPUTS;
}

export class EpsonEHQS100B extends EpsonEHQS100W {
    static readonly INFO = EpsonProjector.infoOf("EH-QS100B", "Epson EH-QS100B", 30, INPUTS);
    readonly info = EpsonEHQS100B.INFO;
}
