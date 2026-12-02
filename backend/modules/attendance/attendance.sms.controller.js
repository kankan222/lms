import { attendanceSms } from "./attendance.sms.service.js";
import AppError from "../../core/errors/AppError.js";

const action = (work) => async (req, res, next) => {
  try {
    for (const key of ["sessionId", "id"]) {
      if (req.params[key] !== undefined && (!Number.isSafeInteger(Number(req.params[key])) || Number(req.params[key]) <= 0)) throw new AppError(`Invalid ${key}`, 400);
    }
    res.json({ success: true, data: await work(req) });
  } catch (error) { next(error); }
};
export const configuration = action(() => attendanceSms.configuration());
export const configure = action((req) => attendanceSms.configure(req.body, req.user.userId));
export const preview = action((req) => attendanceSms.preview(req.params.sessionId, req.body));
export const queue = action((req) => attendanceSms.queue(req.params.sessionId, req.body, req.user.userId));
export const history = action((req) => attendanceSms.history(req.params.sessionId));
export const retry = action((req) => attendanceSms.retry(req.params.sessionId, req.params.id));
