import crypto from "node:crypto";

/**
 * Client of the Xiaomi cloud (the account of the Mi Home / Xiaomi Home app),
 * used to read the tokens of the devices and to download the robot maps.
 *
 * Sign-in: with the e-mail (or phone, or account id) and the password, with a
 * code received by e-mail or SMS when Xiaomi asks for one, or by scanning a QR
 * code with the Xiaomi Home app. The password is only sent to Xiaomi (as the
 * MD5 hash Xiaomi expects) and never kept. The session (with its `passToken`,
 * which renews it without the password) is given to the caller, who keeps it.
 *
 * Requests to the API are signed and RC4-encrypted with a key derived from the
 * `ssecurity` given at sign-in.
 */

export const COUNTRIES = ["de", "i2", "us", "sg", "ru", "tw", "in", "cn"];

export interface CloudSession {
    userId: string;
    ssecurity: string;
    serviceToken: string;
    /** Long-lived token of the account: opens a new session without the password. */
    passToken?: string;
    cUserId?: string;
}

/** The session expired and could not be renewed: the user signs in again. */
export class SessionExpiredError extends Error {
    constructor() {
        super("The Xiaomi session has expired.");
        this.name = "SessionExpiredError";
    }
}

export interface CloudOptions {
    /**
     * Called when Xiaomi refuses the session: gives a renewed one (the request
     * is then sent again, once), or throws.
     */
    renew?: (expired: CloudSession) => Promise<CloudSession>;
}

export interface CloudDevice {
    did: string;
    name: string;
    model: string;
    localip?: string;
    token?: string;
    isOnline?: boolean;
    ssid?: string;
    mac?: string;
    country: string;
}

/** Xiaomi wants a code sent by e-mail or SMS: open `url`, then give the code to `loginWithCode`. */
export class TwoFactorRequiredError extends Error {
    constructor(public readonly url: string) {
        super("Xiaomi asks for a verification code.");
        this.name = "TwoFactorRequiredError";
    }
}

/** Wrong e-mail or password, captcha required, expired code… with a French message for the user. */
export class CloudLoginError extends Error {
    constructor(message: string, public readonly reason: "credentials" | "captcha" | "code" | "other") {
        super(message);
        this.name = "CloudLoginError";
    }
}

/** Overridable for the tests only. */
const ACCOUNT_URL = () => process.env.XIAOMI_ACCOUNT_URL || "https://account.xiaomi.com";
const apiUrl = (country: string) => process.env.XIAOMI_API_URL
    ? process.env.XIAOMI_API_URL.replace("{country}", country)
    : `https://${country === "cn" ? "" : `${country}.`}api.io.mi.com/app`;

const TIMEOUT = 15000;

/** Xiaomi answers `&&&START&&&{json}`. */
function parseJson(text: string): any {
    return JSON.parse(text.replace(/^&&&START&&&/, ""));
}

/** RC4 with the first 1024 bytes of the key stream dropped, as the Xiaomi API does. */
function rc4(key: Buffer, data: Buffer): Buffer {
    const s = Array.from({ length: 256 }, (_, i) => i);
    let j = 0;
    for (let i = 0; i < 256; i++) {
        j = (j + s[i] + key[i % key.length]) & 255;
        [s[i], s[j]] = [s[j], s[i]];
    }
    let i = 0;
    j = 0;
    const next = () => {
        i = (i + 1) & 255;
        j = (j + s[i]) & 255;
        [s[i], s[j]] = [s[j], s[i]];
        return s[(s[i] + s[j]) & 255];
    };
    for (let k = 0; k < 1024; k++) next();
    const out = Buffer.alloc(data.length);
    for (let k = 0; k < data.length; k++) out[k] = data[k] ^ next();
    return out;
}

const randomLetters = (length: number, alphabet: string) =>
    Array.from(crypto.randomBytes(length), (byte) => alphabet[byte % alphabet.length]).join("");

export class XiaomiCloud {
    private readonly clientId = randomLetters(6, "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    private readonly userAgent = `Android-7.1.1-1.0.0-ONEPLUS A3010-136-${randomLetters(13, "ABCDEF")} APP/com.xiaomi.mihome APPV/10.5.201`;
    private cookies: Record<string, string> = {};
    session?: CloudSession;
    private readonly options: CloudOptions;

    constructor(session?: CloudSession, options: CloudOptions = {}) {
        this.session = session;
        this.options = options;
    }

    /** The long-lived token of the account and the like, from the cookies and the answers. */
    private accountTokens(...answers: any[]): Pick<CloudSession, "passToken" | "cUserId"> {
        const passToken = answers.map((a) => a?.passToken).find(Boolean) ?? this.cookies.passToken;
        const cUserId = answers.map((a) => a?.cUserId).find(Boolean) ?? this.cookies.cUserId;
        return { ...(passToken ? { passToken: String(passToken) } : {}), ...(cUserId ? { cUserId: String(cUserId) } : {}) };
    }

    // ---- Sign-in ----

    /** Signs in with the password; throws TwoFactorRequiredError when a code is needed. */
    async login(username: string, password: string): Promise<CloudSession> {
        this.cookies = {};
        const first = parseJson(await (await this.fetch(`${ACCOUNT_URL()}/pass/serviceLogin?sid=xiaomiio&_json=true`, {})).text());
        const sign = first._sign;
        if (!sign) throw new CloudLoginError("Réponse inattendue de Xiaomi (étape 1).", "other");

        const form = new URLSearchParams({
            sid: "xiaomiio",
            hash: crypto.createHash("md5").update(password).digest("hex").toUpperCase(),
            callback: "https://sts.api.io.mi.com/sts",
            qs: "%3Fsid%3Dxiaomiio%26_json%3Dtrue",
            user: username,
            _sign: sign,
            _json: "true",
        });
        const second = parseJson(await (await this.fetch(`${ACCOUNT_URL()}/pass/serviceLoginAuth2`, { method: "POST", body: form.toString() })).text());
        if (!second.ssecurity && second.notificationUrl) throw new TwoFactorRequiredError(second.notificationUrl);
        if (second.captchaUrl) throw new CloudLoginError("Xiaomi demande de recopier une image (captcha) : utilisez plutôt la connexion par QR code.", "captcha");
        if (second.code === 70016 || second.code === 20003) throw new CloudLoginError("Identifiant ou mot de passe incorrect.", "credentials");
        if (!second.ssecurity || !second.userId || !second.location) throw new CloudLoginError(second.desc || "La connexion a été refusée par Xiaomi.", "other");

        const serviceToken = await this.followForServiceToken(sign.startsWith("http") ? sign : second.location);
        this.session = { userId: String(second.userId), ssecurity: second.ssecurity, serviceToken, ...this.accountTokens(second) };
        return this.session;
    }

    /** Finishes a sign-in with the code Xiaomi sent (after TwoFactorRequiredError). */
    async loginWithCode(verifyUrl: string, code: string): Promise<CloudSession> {
        this.cookies = {};
        const start = new URL(verifyUrl);
        if (!start.pathname.includes("/fe/service/identity/authStart")) throw new CloudLoginError("Lien de vérification inattendu.", "other");

        const listUrl = verifyUrl.replace("/fe/service/identity/authStart", "/identity/list");
        const list = parseJson(await (await this.fetch(listUrl, {})).text());
        const flag = list.flag ?? 4;
        const path = flag === 8 ? "/identity/auth/verifyEmail" : "/identity/auth/verifyPhone";
        const verify = await this.fetch(`${start.origin}${path}?_dc=${Date.now()}`, {
            method: "POST",
            body: new URLSearchParams({ ticket: code.trim(), trust: "true", _json: "true", _flag: String(flag) }).toString(),
        });
        const answer = parseJson(await verify.text());
        if (answer.code !== 0 || !answer.location) throw new CloudLoginError("Code refusé par Xiaomi : vérifiez-le, ou demandez-en un nouveau.", "code");

        // The chain of redirections gives the session.
        let location: string = answer.location;
        let ssecurity: string | undefined;
        for (let hop = 0; hop < 10; hop++) {
            const response = await this.fetch(location, {});
            const pragma = response.headers.get("extension-pragma");
            if (pragma && !ssecurity) {
                try { ssecurity = JSON.parse(pragma).ssecurity; } catch { /* not JSON */ }
            }
            const next = response.headers.get("location");
            if (response.status >= 300 && response.status < 400 && next) location = new URL(next, location).toString();
            else break;
        }
        if (!ssecurity || !this.cookies.serviceToken || !this.cookies.userId) throw new CloudLoginError("La connexion n’a pas abouti après le code.", "other");
        this.session = { userId: this.cookies.userId, ssecurity, serviceToken: this.cookies.serviceToken, ...this.accountTokens(answer) };
        return this.session;
    }

    /** Starts a sign-in by QR code: `image` to show, `poll` to give to `waitForQrLogin`. */
    async startQrLogin(): Promise<{ image: string; loginUrl?: string; poll: string; timeout: number }> {
        const url = new URL(`${ACCOUNT_URL()}/longPolling/loginUrl`);
        for (const [key, value] of Object.entries({
            _qrsize: "480", qs: "?sid=xiaomiio&_json=true", callback: "https://sts.api.io.mi.com/sts",
            _hasLogo: "false", sid: "xiaomiio", serviceParam: "", _locale: "fr_FR", _dc: String(Date.now()),
        })) url.searchParams.set(key, value);
        const data = parseJson(await (await this.fetch(url.toString(), {})).text());
        if (!data.qr || !data.lp) throw new CloudLoginError("Xiaomi n’a pas donné de QR code.", "other");
        return { image: data.qr, loginUrl: data.loginUrl, poll: data.lp, timeout: Number(data.timeout) || 300 };
    }

    /**
     * Waits for the QR code to be scanned and approved (long polling): the
     * session, or undefined when it was not scanned in time.
     */
    async waitForQrLogin(poll: string, timeoutMs: number): Promise<CloudSession | undefined> {
        const response = await this.fetch(poll, {}, timeoutMs);
        const data = parseJson(await response.text());
        if (!data.ssecurity || !data.userId || !data.location) return undefined;
        this.cookies = { userId: String(data.userId), ...(data.cUserId ? { cUserId: data.cUserId } : {}), ...(data.passToken ? { passToken: data.passToken } : {}) };
        const serviceToken = await this.followForServiceToken(data.location);
        this.session = { userId: String(data.userId), ssecurity: data.ssecurity, serviceToken, ...this.accountTokens(data) };
        return this.session;
    }

    /**
     * A new session from the `passToken` of the current one, without the
     * password. Throws SessionExpiredError when Xiaomi refuses it (password
     * changed, signed out of the devices…).
     */
    async renew(): Promise<CloudSession> {
        const old = this.session;
        if (!old?.passToken) throw new SessionExpiredError();
        this.cookies = { userId: old.userId, passToken: old.passToken, ...(old.cUserId ? { cUserId: old.cUserId } : {}) };
        let answer: any;
        try {
            answer = parseJson(await (await this.fetch(`${ACCOUNT_URL()}/pass/serviceLogin?sid=xiaomiio&_json=true`, {})).text());
        } catch {
            throw new SessionExpiredError();
        }
        if (answer.code !== 0 || !answer.ssecurity || !answer.location) throw new SessionExpiredError();
        const serviceToken = await this.followForServiceToken(answer.location).catch(() => { throw new SessionExpiredError(); });
        this.session = {
            userId: String(answer.userId ?? old.userId), ssecurity: answer.ssecurity, serviceToken,
            passToken: old.passToken, ...(old.cUserId ? { cUserId: old.cUserId } : {}), ...this.accountTokens(answer),
        };
        return this.session;
    }

    /** Follows the location given at sign-in up to the `serviceToken` cookie. */
    private async followForServiceToken(location: string): Promise<string> {
        let url = location;
        for (let hop = 0; hop < 10 && !this.cookies.serviceToken; hop++) {
            const response = await this.fetch(url, {});
            const next = response.headers.get("location");
            if (response.status >= 300 && response.status < 400 && next) url = new URL(next, url).toString();
            else break;
        }
        if (!this.cookies.serviceToken) throw new CloudLoginError("Xiaomi n’a pas ouvert de session.", "other");
        return this.cookies.serviceToken;
    }

    // ---- API ----

    /** The devices of the account on one regional server. */
    async devices(country: string): Promise<CloudDevice[]> {
        const answer = await this.request(country, "/home/device_list", { getVirtualModel: false, getHuamiDevices: 0 });
        return (answer?.result?.list ?? []).map((device: any) => ({
            did: String(device.did), name: device.name, model: device.model, localip: device.localip || undefined,
            token: device.token || undefined, isOnline: device.isOnline, ssid: device.ssid, mac: device.mac, country,
        }));
    }

    /** The devices of the account on all the regional servers. */
    async allDevices(): Promise<CloudDevice[]> {
        const lists = await Promise.allSettled(COUNTRIES.map((country) => this.devices(country)));
        const found = new Map<string, CloudDevice>();
        for (const list of lists) {
            if (list.status === "fulfilled") for (const device of list.value) if (!found.has(device.did)) found.set(device.did, device);
        }
        if (found.size === 0 && lists.every((list) => list.status === "rejected")) {
            throw (lists[0] as PromiseRejectedResult).reason;
        }
        return [...found.values()];
    }

    /**
     * Downloads a file uploaded by a device (robot maps). The Xiaomi robots
     * (xiaomi.vacuum.*) keep theirs behind the "_pro" address: the other one
     * gives them an empty file. Each address is the fallback of the other.
     */
    async interimFile(country: string, objectName: string, pro = false): Promise<Buffer> {
        const paths = ["/v2/home/get_interim_file_url_pro", "/v2/home/get_interim_file_url"];
        if (!pro) paths.reverse();
        let answer = await this.request(country, paths[0], { obj_name: objectName });
        if (!answer?.result?.url) answer = await this.request(country, paths[1], { obj_name: objectName });
        const url = answer?.result?.url;
        if (!url) throw new Error(`No file for this map (code ${answer?.code}).`);
        const file = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
        if (!file.ok) throw new Error(`Map download failed (${file.status}).`);
        return Buffer.from(await file.arrayBuffer());
    }

    /**
     * A signed and RC4-encrypted request to the API. When Xiaomi refuses the
     * session, it is renewed (see CloudOptions.renew) and the request sent again.
     */
    async request(country: string, path: string, data: object): Promise<any> {
        try {
            return await this.send(country, path, data);
        } catch (error) {
            if (!(error instanceof SessionExpiredError) || !this.options.renew || !this.session) throw error;
            this.session = await this.options.renew(this.session);
            return this.send(country, path, data);
        }
    }

    private async send(country: string, path: string, data: object): Promise<any> {
        const session = this.session;
        if (!session) throw new Error("Not signed in to the Xiaomi cloud.");
        const url = apiUrl(country) + path;
        const nonce = Buffer.concat([crypto.randomBytes(8), Buffer.alloc(4)]);
        nonce.writeUInt32BE(Math.floor(Date.now() / 60000), 8);
        const nonceText = nonce.toString("base64");
        const signedNonce = crypto.createHash("sha256").update(Buffer.from(session.ssecurity, "base64")).update(nonce).digest("base64");
        const key = Buffer.from(signedNonce, "base64");

        const signature = (params: Record<string, string>) => {
            const parts = ["POST", "/" + url.split("/app/").slice(1).join("/app/"),
                ...Object.keys(params).sort().map((name) => `${name}=${params[name]}`), signedNonce];
            return crypto.createHash("sha1").update(parts.join("&")).digest("base64");
        };
        const params: Record<string, string> = { data: JSON.stringify(data) };
        params.rc4_hash__ = signature(params);
        for (const name of Object.keys(params)) params[name] = rc4(key, Buffer.from(params[name], "utf8")).toString("base64");
        params.signature = signature(params);
        params.ssecurity = session.ssecurity;
        params._nonce = nonceText;

        const response = await fetch(url, {
            method: "POST",
            signal: AbortSignal.timeout(TIMEOUT),
            headers: {
                "User-Agent": this.userAgent,
                "Accept-Encoding": "identity",
                "Content-Type": "application/x-www-form-urlencoded",
                "x-xiaomi-protocal-flag-cli": "PROTOCAL-HTTP2",
                "MIOT-ENCRYPT-ALGORITHM": "ENCRYPT-RC4",
                Cookie: [
                    "sdkVersion=accountsdk-18.8.15", `deviceId=${this.clientId}`, `userId=${session.userId}`,
                    `yetAnotherServiceToken=${session.serviceToken}`, `serviceToken=${session.serviceToken}`,
                    "locale=fr_FR", "channel=MI_APP_STORE",
                ].join("; "),
            },
            body: new URLSearchParams(params).toString(),
        });
        if (response.status === 401 || response.status === 403) throw new SessionExpiredError();
        if (!response.ok) throw new Error(`Xiaomi cloud error ${response.status}.`);
        const text = await response.text();
        return JSON.parse(rc4(key, Buffer.from(text, "base64")).toString("utf8"));
    }

    // ---- HTTP with cookies ----

    private async fetch(url: string, init: { method?: string; body?: string }, timeout = TIMEOUT): Promise<Response> {
        const response = await fetch(url, {
            method: init.method ?? "GET",
            body: init.body,
            redirect: "manual",
            signal: AbortSignal.timeout(timeout),
            headers: {
                "User-Agent": this.userAgent,
                "Content-Type": "application/x-www-form-urlencoded",
                Cookie: ["sdkVersion=accountsdk-18.8.15", `deviceId=${this.clientId}`,
                    ...Object.entries(this.cookies).map(([name, value]) => `${name}=${value}`)].join("; "),
            },
        });
        for (const cookie of response.headers.getSetCookie()) {
            const [pair] = cookie.split(";");
            const index = pair.indexOf("=");
            if (index > 0) {
                const value = pair.slice(index + 1).trim();
                if (value && value !== "EXPIRED") this.cookies[pair.slice(0, index).trim()] = value;
            }
        }
        if (response.status >= 500) throw new Error(`Xiaomi answered ${response.status}.`);
        return response;
    }
}
