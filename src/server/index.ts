import { getRoutes } from './debug';

import Api from "./api";
import Configuration from "./configuration";
import DatabaseInstance from "./data/database-instance";
import { log } from "./lib/logger";
import CRONManager from "./lib/api/CRONManager";
import { startEventRetention } from "./lib/api/EventRetention";
import { resumePowerfulRuns } from "./api/air/daikin/powerful";
import { restoreSession } from "./lib/xiaomi/cloud/session";
import { setLocalBase } from "./lib/live/LiveHub";
import { startVacuumMonitor } from "./lib/notifications/VacuumMonitor";
import { startNotificationRelay } from "./lib/notifications";
import { sealExistingSecrets } from "./lib/api/secretFields";

async function start(): Promise<void> {
    const scopeBoot = "BOOT";
    const scopeConfig = "CONFIG";
    const scopeApi = "API";
    const cronScope = "CRON";

    log.info(scopeBoot, "HomeComfort Server starting…");
    log.info(scopeBoot, `NODE_ENV=${process.env.NODE_ENV || "undefined"}`);
    log.info(scopeBoot, `PID=${process.pid}`);
    log.info(scopeBoot, `Node version=${process.version}`);

    const cfg = Configuration.getInstance();
    log.info(scopeConfig, "Loading environment variables");
    log.info(scopeConfig, `API_HOSTNAME=${cfg.getApiHostname()}`);
    log.info(scopeConfig, `API_PORT=${cfg.getApiPort()}`);
    log.info(scopeConfig, `DATABASE_URI=${cfg.getDatabaseUri()}`);
    log.info(scopeConfig, `DATABASE_PORT=${cfg.getDatabasePort()}`);
    log.info(scopeConfig, `DATABASE_DBNAME=${cfg.getDatabaseDbname()}`);
    log.info(scopeConfig, `DATABASE_AUTH=${cfg.getDatabaseAuth()}`);
    if (process.env.TZ) log.info(scopeConfig, `TZ=${process.env.TZ}`);
    log.info(scopeConfig, `LOG_LEVEL=${process.env.LOG_LEVEL || "INFO"}`);

    if (log.debugEnabled()) log.debug(scopeApi, `Routes:\n${getRoutes(Api).join("\n")}`);

    // Mongo
    await DatabaseInstance.getInstance().connect();

    // The Xiaomi session saved before the restart (encrypted), if any.
    await restoreSession();

    // The passwords and tokens of the devices still in clear: encrypted with HELIX_SECRET.
    await sealExistingSecrets().catch((error) => log.error(scopeApi, "The device secrets could not be encrypted.", error));

    // Events older than the retention (1 month) are deleted now, then every hour.
    startEventRetention();

    // Express
    log.info(scopeApi, "Initializing Express application");
    const server = Api.listen(cfg.getApiPort(), cfg.getApiHostname(), async () => {
        log.info(scopeApi, `Server listening on http://${cfg.getApiHostname()}:${cfg.getApiPort()}`);
        // The live states are read through the API itself, where it listens.
        const address = server.address();
        const host = typeof address === "object" && address && !["0.0.0.0", "::", ""].includes(address.address) ? address.address : "127.0.0.1";
        setLocalBase(`http://${host.includes(":") ? `[${host}]` : host}:${typeof address === "object" && address ? address.port : cfg.getApiPort()}`);

        // End of cleaning and robot errors, notified even with no screen open
        // (not after the scheduler: resuming a "Puissant" run can wait for an air conditioner).
        startVacuumMonitor();
        startNotificationRelay();

        try {
            log.info(cronScope, "Initializing scheduler");
            await CRONManager.launchJobs();
            log.info(cronScope, "Scheduler started");
            // "Puissant" runs in progress when the server stopped.
            await resumePowerfulRuns();
        } catch (err) {
            log.error(cronScope, "Scheduler initialization failed", err);
        }
    });

    process.on("SIGINT", () => {
        log.warn(scopeBoot, "SIGINT received, shutting down");
        server.close(() => process.exit(0));
    });
    process.on("SIGTERM", () => {
        log.warn(scopeBoot, "SIGTERM received, shutting down");
        server.close(() => process.exit(0));
    });
}

start().catch((err) => {
    log.error("BOOT", "Fatal error during startup", err);
    process.exit(1);
});