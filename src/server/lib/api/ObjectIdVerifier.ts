import {NextFunction, Request, Response} from "express";
import { Types } from "mongoose";
import { badRequest } from "./errors";

export default function (paramsToVerify: string[], req: Request, res: Response, next: NextFunction) {
    for (const param of paramsToVerify) {
        try {
            new Types.ObjectId(req.params[param] as string);
        } catch (error) {
            return badRequest(res, `Identifiant invalide (${param}).`);
        }
    }
}
