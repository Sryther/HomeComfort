import { HttpError } from "../api/errors";
import { EpsonEHQS100B, EpsonEHQS100W } from "./epson/EHQS100";
import { ViewSonicPX800HD } from "./viewsonic/PX800HD";
import { ProjectorModelInfo, VideoProjector } from "./VideoProjector";

/**
 * The models Helix knows, by brand. A new model: a subclass of its brand's
 * class, added here (and to the `projectorModel` list of the brand's schema).
 */
const MODELS: Record<string, Record<string, { info: ProjectorModelInfo; create: (device: any) => VideoProjector }>> = {
    viewsonic: {
        PX800HD: { info: ViewSonicPX800HD.INFO, create: (d) => new ViewSonicPX800HD(d.name, d.serialPortPath) },
    },
    epson: {
        "EH-QS100W": { info: EpsonEHQS100W.INFO, create: (d) => new EpsonEHQS100W(d.name, d) },
        "EH-QS100B": { info: EpsonEHQS100B.INFO, create: (d) => new EpsonEHQS100B(d.name, d) },
    },
};

export const DEFAULT_MODEL: Record<string, string> = { viewsonic: "PX800HD", epson: "EH-QS100W" };

export const modelsOf = (brand: string): string[] => Object.keys(MODELS[brand] ?? {});

export const allModels = (): ProjectorModelInfo[] => Object.values(MODELS).flatMap((models) => Object.values(models).map((m) => m.info));

/** The driver of a projector saved in Helix. */
export function projectorFor(brand: string, device: { name: string; projectorModel?: string }): VideoProjector {
    const models = MODELS[brand];
    const model = models?.[device.projectorModel || DEFAULT_MODEL[brand]];
    if (!model) throw new HttpError(400, `Modèle de vidéoprojecteur inconnu : ${brand} ${device.projectorModel ?? ""}.`.replace(" .", "."));
    return model.create(device);
}
