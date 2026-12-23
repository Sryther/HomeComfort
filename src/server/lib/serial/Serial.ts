import { SerialPort, ReadlineParser } from "serialport";
import _ = require("lodash");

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
                        console.error(`Error opening SerialPort ${pathToPort}.`, error);
                        return reject(error.message);
                    }
                }
            );

            port.on("open", async () => {
                console.log(`Writing on SerialPort ${pathToPort} data ${value}.`);
                port.write(Buffer.from(value, encoding), async (error: Error | null | undefined) => {
                    await close(port);

                    if (error) {
                        console.error(`Error when writing to SerialPort ${pathToPort}.`, error);
                        return reject(error.message);
                    }

                    return resolve(null);
                });
            });

            port.on('data', (data: Buffer) => {
                console.log(data.toString("hex"));
            });
        } catch(error: any) {
            console.error(`Generic error when writing to SerialPort ${pathToPort}.`, error);
            return reject(error.message);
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
                        console.error(`Error opening SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        return reject(error.message);
                    }
                }
            );

            port.on("open", async () => {
                const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }));

                console.log(`Reading on SerialPort ${pathToPort} data ${value}.`);
                port.write(Buffer.from(value, encoding), async (error: Error | null | undefined) => {
                    if (error) {
                        console.error(`Error when writing to SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return reject(error.message);
                    }

                    parser.on('data', async (data: any) => {
                        console.log(`SerialPort on ${pathToPort} returned data ${data}.`);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return resolve(data);
                    });

                    parser.once('error', async (error: Error) => {
                        console.error(`Error parsing response from SerialPort ${pathToPort}.`, error);

                        handleTimeoutTermination(timeout);
                        await close(port);
                        return reject(error.message);
                    });
                });
            });

            port.on('data', async (data: Buffer) => {
                handleTimeoutTermination(timeout);
                await close(port);
                return resolve(data.toString("hex"));
            });
        } catch(error: any) {
            console.error(`Generic error when writing to SerialPort ${pathToPort}.`, error);
            return reject(error.message);
        }
    });
};

const close = async (port: SerialPort) => {
    return new Promise((resolve, reject) => {
        port.close((error: Error | null) => {
            if (error) {
                console.error(`Error when closing port.`, error);
                return reject(error.message);
            }
            return resolve(null);
        });
    });
}

const handleTimeoutTermination = (timeout: NodeJS.Timeout) => {
    clearTimeout(timeout);
}

export default { write, read };
