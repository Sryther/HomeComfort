import * as express from "express";
import { promises as fs } from "fs";
import { Request, Response } from "express";
import { SerialPort } from "serialport";

import DaikinAirConditioner from "../../data/models/air/daikin/AirConditionner";
import Roborock from "../../data/models/cleaning/roborock/Roborock";
import Lumene from "../../data/models/projection-screen/lumene/Lumene";
import ViewSonic from "../../data/models/video-projector/viewsonic/ViewSonic";
import EpsonProjector from "../../data/models/video-projector/epson/Epson";
import { badRequest, sendError } from "../../lib/api/errors";
import { describe, describeRouter } from "../../lib/api/openapi";
import { log } from "../../lib/logger";
import { IN_TRASH } from "../../lib/api/softDelete";
import { cloudDevices, signedIn } from "../../lib/xiaomi/cloud/session";
import { discover as discoverMiio } from "../../lib/xiaomi/miio/MiioClient";
import { MIOT_VACUUMS } from "../../lib/xiaomi/vacuum";
import { discover as discoverDaikin } from "../air/daikin/client";

/**
 * What can be found for the "add a device" wizard: each result gives the
 * values to put in the form of the device (`values`), and says whether Helix
 * already has it. Nothing secret is sent (the robot tokens stay on the server:
 * `cloudDid` is given to POST /cleaning/roborocks/devices/:id/cloud-token).
 */

const SCOPE = "DISCOVERY";

export interface Found {
    label: string;
    detail?: string;
    values: Record<string, unknown>;
    /** Already in Helix. */
    known: boolean;
    /** Robots of the Xiaomi account: the token is taken from it once the robot is added. */
    cloudDid?: string;
    /** Not in Helix, but in its trash: to restore rather than add again (POST /api/<path>/trash/<id>/restore). */
    trashed?: Trashed;
}

interface Trashed { path: string; id: string; name: string }

/** The devices of a model in the trash, by the value of one of their fields (an address, a port). */
async function trashedBy(model: any, path: string, field: string): Promise<Map<string, Trashed>> {
    const devices = await model.find(IN_TRASH, { [field]: 1, name: 1 }).lean();
    return new Map(devices.filter((d: any) => d[field]).map((d: any) => [String(d[field]), { path, id: String(d._id), name: d.name }]));
}

/** "ret=OK,…,name=%43%6c%69%6d,…" → "Clim" */
const daikinName = (answer: string): string | undefined => {
    const match = /(?:^|,)name=([^,]*)/.exec(answer);
    try {
        return match ? decodeURIComponent(match[1]) : undefined;
    } catch {
        return match?.[1];
    }
};

async function airConditioners(): Promise<Found[]> {
    const [units, known, trashed] = await Promise.all([discoverDaikin(20), DaikinAirConditioner.find({}, { ip4: 1 }), trashedBy(DaikinAirConditioner, "air/daikin", "ip4")]);
    const addresses = new Set(known.map((ac: any) => ac.ip4));
    return Object.entries(units).map(([ip, answer]) => {
        const name = daikinName(String(answer));
        const isKnown = addresses.has(ip);
        return { label: name || `Climatiseur ${ip}`, detail: ip, values: { name: name || "Climatiseur", ip4: ip }, known: isKnown, trashed: isKnown ? undefined : trashed.get(ip) };
    });
}

async function vacuums(): Promise<{ found: Found[]; signedIn: boolean }> {
    const [known, trashed] = await Promise.all([Roborock.find({}, { ip: 1 }), trashedBy(Roborock, "cleaning/roborocks/devices", "ip")]);
    const addresses = new Set(known.map((r: any) => r.ip).filter(Boolean));
    const found = new Map<string, Found>();
    const account = await signedIn().catch(() => false);
    if (account) {
        try {
            for (const d of await cloudDevices(true)) {
                if (!/\.vacuum\./.test(d.model)) continue;
                const supported = !!MIOT_VACUUMS[d.model] || /^(rockrobo|roborock)\.vacuum\./.test(d.model);
                found.set(d.localip || d.did, {
                    label: d.name || MIOT_VACUUMS[d.model]?.name || d.model,
                    detail: [MIOT_VACUUMS[d.model]?.name ?? d.model, d.localip, d.isOnline ? undefined : "hors ligne", supported ? undefined : "modèle non pris en charge"].filter(Boolean).join(" · "),
                    values: { name: d.name || "Aspirateur", ip: d.localip || undefined, type: MIOT_VACUUMS[d.model] ? d.model : "default" },
                    known: !!d.localip && addresses.has(d.localip),
                    cloudDid: d.did,
                });
            }
        } catch (error) {
            log.warn(SCOPE, "The devices of the Xiaomi account could not be read.", error);
        }
    }
    try {
        for (const d of await discoverMiio(3000)) {
            if (found.has(d.address)) continue;
            // Devices of other kinds answer too: only the ones the account does not explain are listed, as "Xiaomi device".
            found.set(d.address, {
                label: `Appareil Xiaomi ${d.address}`,
                detail: "Trouvé sur le réseau ; le jeton se récupère depuis le compte Xiaomi.",
                values: { name: "Aspirateur", ip: d.address, type: "default" },
                known: addresses.has(d.address),
            });
        }
    } catch (error) {
        log.warn(SCOPE, "The local miIO search failed.", error);
    }
    for (const [address, item] of found) {
        if (!item.known && trashed.has(address)) item.trashed = trashed.get(address);
    }
    return { found: [...found.values()], signedIn: account };
}

/** The serial ports: from udev, or else (container without udevadm) the USB adapters seen in /dev. */
async function listPorts(): Promise<{ path: string; manufacturer?: string; serialNumber?: string }[]> {
    try {
        return await SerialPort.list();
    } catch (error) {
        log.debug(SCOPE, "SerialPort.list failed, reading /dev.", error);
        const byId = await fs.readdir("/dev/serial/by-id").catch(() => [] as string[]);
        const names = (await fs.readdir("/dev").catch(() => [] as string[])).filter((name) => /^tty(USB|ACM)\d+$/.test(name));
        return [
            ...names.map((name) => ({ path: `/dev/${name}` })),
            ...byId.map((name) => ({ path: `/dev/serial/by-id/${name}`, manufacturer: "lien stable (by-id)" })),
        ];
    }
}

async function serialPorts(): Promise<Found[]> {
    const [ports, screens, projectors, epsons, trashedScreens, trashedProjectors, trashedEpsons] = await Promise.all([
        listPorts(), Lumene.find({}, { serialPortPath: 1 }), ViewSonic.find({}, { serialPortPath: 1 }),
        EpsonProjector.find({ connection: "serial" }, { serialPortPath: 1 }),
        trashedBy(Lumene, "projection-screen/lumene", "serialPortPath"), trashedBy(ViewSonic, "video-projector/viewsonic", "serialPortPath"),
        trashedBy(EpsonProjector, "video-projector/epson", "serialPortPath"),
    ]);
    const used = new Set([...screens, ...projectors, ...epsons].map((d: any) => d.serialPortPath));
    return ports.map((port) => ({
        label: port.path,
        detail: [port.manufacturer, port.serialNumber].filter(Boolean).join(" · ") || undefined,
        values: { serialPortPath: port.path },
        known: used.has(port.path),
        // A free port: a device of the trash may have used it (either kind; the wizard says which).
        trashed: used.has(port.path) ? undefined : trashedScreens.get(port.path) ?? trashedProjectors.get(port.path) ?? trashedEpsons.get(port.path),
    }));
}

const router = describeRouter(express.Router(), { tag: "Discovery" });

router.get("/:kind", describe(async (req: Request, res: Response) => {
    try {
        switch (req.params.kind) {
            case "air": return res.status(200).json({ found: await airConditioners() });
            case "vacuum": return res.status(200).json(await vacuums());
            case "serial": return res.status(200).json({ found: await serialPorts() });
            default: return badRequest(res, "Recherche possible : air (climatiseurs Daikin), vacuum (robots Xiaomi), serial (ports série du serveur).");
        }
    } catch (error) {
        return sendError(res, SCOPE, error, "La recherche a échoué.");
    }
}, {
    summary: "Look for devices to add: `air` (Daikin units), `vacuum` (Xiaomi robots, local network and account), `serial` (serial ports of the server)",
    description: "`{ found: [{ label, detail, values, known, cloudDid?, trashed? }], signedIn? }`: `trashed` ({ path, id, name }) is a device of the trash found again, to restore; `values` fills the form of the device. The Hue bridges are found and paired by GET /light/hue/bridge/discover.",
    params: { kind: "`air`, `vacuum` or `serial`" },
}));

export default router;
