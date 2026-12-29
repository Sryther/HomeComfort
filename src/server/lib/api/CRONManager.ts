import { CronJob, sendAt } from 'cron';
import {Types} from "mongoose";
import cronstrue from 'cronstrue/i18n';
import axios, {Method, AxiosRequestConfig} from "axios";

import Schedule, {ScheduleDocument} from '../../data/models/schedule/Schedule';
import Config from '../../configuration';
import {SceneDocument} from "../../data/models/scene/Scene";
import {ActionDocument} from "../../data/models/action/Action";
import { log } from "../logger";
import { trashedDeviceOf } from "./trash";

const addSchedule = async (deviceType: string | undefined, deviceId: Types.ObjectId | string | undefined, cronExpression: string, description: string, route: string, httpVerb: string, args: any): Promise<ScheduleDocument> => {
    const schedule = new Schedule({
        cronExpression: cronExpression,
        description: cronstrue.toString(cronExpression, {locale: "fr"}) + "\n" + description,
        action: {
            deviceType: deviceType,
            deviceId: deviceId,
            route: route,
            httpVerb: httpVerb,
            args: args
        }
    });

    if (schedule.action.args === undefined || schedule.action.args === null) {
        delete schedule.action.args;
    }

    log.info("CRON", `Saving schedule for device ${schedule.action.deviceId} (${schedule.action.deviceType}): ${schedule.action.description}.`);

    await schedule.save();

    return schedule;
}

const removeSchedule = async (id: string): Promise<boolean> => {
    const schedule = await Schedule.findById(id);
    if (schedule) {
        log.info("CRON", `Deleting schedule ${schedule._id} for device ${schedule.action.deviceId} (${schedule.action.deviceType}): ${schedule.action.description}.`);
        await schedule.deleteOne();
        return true;
    }
    return false;
}

export default class CRONManager {
    static cronjobs: Map<string, CronJob> = new Map();

    static axiosInstance = axios.create({
        baseURL: `http://127.0.0.1:${Config.getInstance().getApiPort()}`
    });

    static async launchJobs() {
        const schedules = await Schedule.find();

        log.info("CRON", `Found ${schedules.length} schedules`);

        for (const schedule of schedules) {
            log.info("CRON", `Scheduling job id=${schedule._id} cron="${schedule.cronExpression}"`);
            this.register(schedule);
        }
    }

    /**
     * Registers (and starts) a live CronJob for the given schedule, replacing any
     * existing job with the same id. The job map is keyed by the string form of the
     * schedule id so it can be looked up again on removal. A paused schedule
     * (`enabled: false`) only has its job stopped.
     */
    static register(schedule: ScheduleDocument): CronJob | null {
        const id = String(schedule._id);

        const existing = this.cronjobs.get(id);
        if (existing !== undefined) {
            existing.stop();
            this.cronjobs.delete(id);
        }

        if (schedule.enabled === false) {
            return null;
        }

        const job = new CronJob(schedule.cronExpression, async () => {
            try {
                await this.runJob(schedule);
            } catch (error: any) {
                log.error("CRON", `Job id=${id} failed: ${error?.message ?? error}`);
            }
        });
        job.start();

        this.cronjobs.set(id, job);

        return job;
    }

    static async runAction(action: ActionDocument) {
        try {
            log.debug("CRON", `Invoking route ${action.httpVerb} ${action.route} with arguments: ${JSON.stringify(action.args)}`);

            const verb: Method = action.httpVerb as unknown as Method;

            // Routes are mounted under `/api`, but the axios instance targets the
            // server root (no prefix). Normalise here so stored routes work whether
            // or not they already include the `/api` prefix (idempotent).
            let url = action.route;
            if (!url.startsWith("/api")) {
                url = `/api${url.startsWith("/") ? "" : "/"}${url}`;
            }

            const requestConfig: AxiosRequestConfig = {
                method: verb,
                url: url,
                headers: {
                    "helix": "self"
                }
            };

            if (action.args) {
                if (action.httpVerb === "get" || action.httpVerb === "GET") {
                    requestConfig.params = action.args;
                } else {
                    requestConfig.data = action.args;
                }
            }
            return await this.axiosInstance.request(requestConfig);
        } catch (error: any) {
            return Promise.reject(error);
        }
    }

    static async runJob(schedule: ScheduleDocument) {
        const trashed = await trashedDeviceOf(schedule.action);
        if (trashed) {
            log.info("CRON", `Job id=${schedule._id} skipped: its device ${trashed.name ?? trashed.id} is in the trash`);
            return null;
        }
        return await this.runAction(schedule.action);
    }

    /**
     * When a schedule will run next (in the server time zone), or null when it
     * is paused or its expression cannot be read.
     */
    static nextRun(schedule: Pick<ScheduleDocument, "cronExpression" | "enabled">): string | null {
        if (schedule.enabled === false) return null;
        try {
            return sendAt(schedule.cronExpression).toISO();
        } catch {
            return null;
        }
    }

    /**
     * Runs the actions of a scene: the devices all at once, the actions of a
     * device one after the other, in their order (turn the projector on, then
     * choose its input). Tells how many were done and which ones failed (by
     * their description, or their route).
     */
    static async runScene(scene: SceneDocument): Promise<{ total: number, done: number, failed: string[] }> {
        // The actions of the devices in the trash are left out (not failed).
        const all = scene.actions ?? [];
        const trashed = await Promise.all(all.map((action) => trashedDeviceOf(action)));
        const actions = all.filter((_action, index) => trashed[index] === null);
        if (actions.length < all.length) {
            log.info("SCENE", `Scene ${scene._id}: ${all.length - actions.length} action(s) left out, their device is in the trash`);
        }
        const results: PromiseSettledResult<unknown>[] = new Array(actions.length);
        const byDevice = new Map<string, number[]>();
        [...actions.keys()]
            .sort((a, b) => (actions[a].order ?? a) - (actions[b].order ?? b) || a - b)
            .forEach((index) => {
                const key = String(actions[index].deviceId ?? index);
                byDevice.set(key, [...(byDevice.get(key) ?? []), index]);
            });
        await Promise.all([...byDevice.values()].map(async (indexes) => {
            for (const index of indexes) {
                try {
                    results[index] = { status: "fulfilled", value: await this.runAction(actions[index]) };
                } catch (reason) {
                    results[index] = { status: "rejected", reason };
                }
            }
        }));
        const failed = results
            .map((result, index) => result.status === "rejected" ? (actions[index].description || actions[index].route) : null)
            .filter((description): description is string => description !== null);
        for (const [index, result] of results.entries()) {
            if (result.status === "rejected") {
                log.error("SCENE", `Action ${actions[index].route} of scene ${scene._id} failed: ${result.reason?.message ?? result.reason}`);
            }
        }
        return { total: actions.length, done: actions.length - failed.length, failed };
    }

    static async addJob(deviceType: string | undefined, deviceId: Types.ObjectId | string | undefined, cronExpression: string, description: string, route: string, httpVerb: string, args: any): Promise<ScheduleDocument | null> {
        try {
            const schedule = await addSchedule(deviceType, deviceId, cronExpression, description, route, httpVerb, args);

            this.register(schedule);

            return schedule;
        } catch (error) {
            log.error("CRON", `Couldn't save schedule for ${deviceType} ${deviceId} with CRON expression '${cronExpression}'`, error);
            throw error;
        }
    }

    static async removeJob(id: string): Promise<boolean> {
        try {
            await removeSchedule(id);

            if (this.cronjobs.has(id)) {
                const job = this.cronjobs.get(id);
                if (job !== undefined) {
                    job.stop();

                    this.cronjobs.delete(id);
                    return true;
                }
            }
            return false;
        } catch (e) {
            log.error("CRON", `Couldn't remove schedule ${id}`, e);
            return false;
        }
    }
}
