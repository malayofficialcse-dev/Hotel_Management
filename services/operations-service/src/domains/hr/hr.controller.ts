import type { Request, Response } from "express";
import { HrService } from "./hr.service.js";

const service = new HrService();

type AuthUser = { id?: string; role?: string; hotelId?: string };
type HrRequest = Request & { body: Record<string, unknown>; query: Record<string, unknown> };

function userFrom(res: Response): AuthUser {
  return (res.locals.authUser || {}) as AuthUser;
}

function requestedHotel(req: HrRequest, res: Response) {
  const user = userFrom(res);
  const role = String(user.role || "").toUpperCase();
  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    const value = req.query.hotelId ?? req.body.hotelId;
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }
  if (!user.hotelId) throw Object.assign(new Error("Your staff account is not assigned to a hotel"), { statusCode: 403 });
  return user.hotelId;
}

export class HrController {
  async payroll(req: HrRequest, res: Response) {
    res.json(await service.listPayroll(requestedHotel(req, res), typeof req.query.month === "string" ? req.query.month : undefined));
  }

  async generatePayroll(req: HrRequest, res: Response) {
    res.status(201).json(await service.generatePayroll(req.body.month, requestedHotel(req, res)));
  }

  async updatePayroll(req: HrRequest, res: Response) {
    res.json(await service.setPayrollStatus(req.params.id, req.body.status, requestedHotel(req, res)));
  }

  async holidays(req: HrRequest, res: Response) {
    res.json(await service.listHolidays(requestedHotel(req, res)));
  }

  async createHoliday(req: HrRequest, res: Response) {
    res.status(201).json(await service.createHoliday(req.body, requestedHotel(req, res)));
  }

  async updateHoliday(req: HrRequest, res: Response) {
    res.json(await service.updateHoliday(req.params.id, req.body, requestedHotel(req, res)));
  }

  async deleteHoliday(req: HrRequest, res: Response) {
    await service.deleteHoliday(req.params.id, requestedHotel(req, res));
    res.status(204).end();
  }

  async leaveRequests(req: HrRequest, res: Response) {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    res.json(await service.listLeaveRequests(requestedHotel(req, res), status));
  }

  async createLeaveRequest(req: HrRequest, res: Response) {
    res.status(201).json(await service.createLeaveRequest(req.body, requestedHotel(req, res)));
  }

  async updateLeaveRequest(req: HrRequest, res: Response) {
    res.json(await service.setLeaveStatus(req.params.id, req.body.status, userFrom(res).id, requestedHotel(req, res)));
  }

  async attendance(req: HrRequest, res: Response) {
    res.json(await service.listAttendance(req.query.date, requestedHotel(req, res)));
  }

  async saveAttendance(req: HrRequest, res: Response) {
    res.status(201).json(await service.saveAttendance(req.body, requestedHotel(req, res)));
  }
}
