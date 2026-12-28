import { SerialPort, ReadlineParser } from "serialport";
import _ = require("lodash");

import { log } from "../logger";

const SCOPE = "SERIAL";

/** A serial port that could not be opened, written or read. */
export class SerialPortError extends Error {
    constructor(readonly path: string, readonly step: string, cause: any) {
        super(`${step} ${path}: ${cause?.message ?? cause}`);
        this.name = "SerialPortError";
        if (cause instanceof Error && cause.stack) this.stack = `${this.name}: ${this.message}\n${cause.stack}`;
    }
}

const write = async (pathToPort: string, baudRate: number, value: any, encoding?: BufferEncoding): Promise<any> => {
    if (_.isNil(encoding)) {
        encoding = "hex";
    }

    return new Promise((resolve, reject) => {
        try {
            const port = new SerialPort(
                {path: pathToPort, baudRate: baudRate, stopBits: 1, dataBits: 8, parity: "none"},
                async (error: Error | null | undefined) => {
                    if (error) {
                        log.debug(SCOPE, `Error opening SerialPort ${pathToPort}.`, error);
                        return reject(new SerialPortError(pathToPort, "Port série", error));
                    }
                }
            );

            port.on("open", async () => {
                log.debug(SCOPE, `Writing on SerialPort ${pathToPort} data ${value}.`);
                port.write(Buffer.from(value, encoding), async (error: Error | null | undefined) => {
                    await close(port);

                    if (error) {
                        log.debug(SCOPE, `Error when writing to SerialPort ${pathToPort}.`, error);
                        return reject(new SerialPortError(pathToPort, "Port série", error));
                    }

                    return resolve(null);
                });
            });

            port.on('data', (data: Buffer) => {
                log.debug(SCOPE, `SerialPort ${pathToPort} sent ${data.toString("hex")}.`);
            });
        } catch(error: any) {
            log.debug(SCOPE, `Generic error when writing to SerialPort ${pathToPort}.`, error);
            return reject(new SerialPortError(pathToPort, "Port série", error));
        }
    });
};

const read = async (pathToPort: string, baudRate: number, value: any, encoding?: BufferEncoding): Promise<any> => {
    if (_.isNil(encoding)) {
        encoding = "hex";
    }

    return new Promise((resolve, reject) => {
        try {
            const timeout = setTimeout(async () => {
                await close(port);
                return resolve(null);
            }, 15000);

            const port = new SerialPort(
                {path: pathToPort, baudRate: baudRate, stopBits: 1, dataBits: 8, parity: "none"},
                (error: Error | null | undefined) => {
                    if (error) {
                        log.debug(SCOPE, `Error opening SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        return reject(new SerialPortError(pathToPort, "Port série", error));
                    }
                }
            );

            port.on("open", async () => {
                const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }));

                log.debug(SCOPE, `Reading on SerialPort ${pathToPort} data ${value}.`);
                port.write(Buffer.from(value, encoding), async (error: Error | null | undefined) => {
                    if (error) {
                        log.debug(SCOPE, `Error when writing to SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return reject(new SerialPortError(pathToPort, "Port série", error));
                    }

                    parser.on('data', async (data: any) => {
                        log.debug(SCOPE, `SerialPort on ${pathToPort} returned data ${data}.`);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return resolve(data);
                    });

                    parser.once('error', async (error: Error) => {
                        log.debug(SCOPE, `Error parsing response from SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return reject(new SerialPortError(pathToPort, "Port série", error));
                    });
                });
            });

            port.on('data', async (data: Buffer) => {
                handleTimeoutTermination(timeout);
                await close(port);
                return resolve(data.toString("hex"));
            });
        } catch(error: any) {
            log.debug(SCOPE, `Generic error when writing to SerialPort ${pathToPort}.`, error);
            return reject(new SerialPortError(pathToPort, "Port série", error));
        }
    });
};

const close = async (port: SerialPort) => {
    return new Promise((resolve, reject) => {
        port.close((error: Error | null) => {
            if (error) {
                log.debug(SCOPE, `Error when closing port ${port.path}.`, error);
                return reject(new SerialPortError(port.path, "Port série", error));
            }
            return resolve(null);
        });
    });
}

const handleTimeoutTermination = (timeout: NodeJS.Timeout) => {
    clearTimeout(timeout);
}

export default { write, read };
