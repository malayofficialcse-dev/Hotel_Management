import type { Request, Response } from "express";
import { HrService } from "./hr.service.js";

const service = new HrService();

type AuthUser = { id?: string; email?: string; role?: string; hotelId?: string; permissions?: Record<string, unknown> | null };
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

function canManagePayroll(res: Response) {
  return ["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER", "HR", "HR_ADMIN"].includes(String(userFrom(res).role || "").toUpperCase());
}

function canManageHr(res: Response, action: "create" | "edit") {
  if (canManagePayroll(res)) return true;
  const permissions = userFrom(res).permissions;
  if (!permissions || typeof permissions !== "object") return false;
  const employees = permissions.employees;
  return Boolean(employees && typeof employees === "object" && (employees as Record<string, unknown>)[action] === true);
}

export class HrController {
  async payrollRuns(req: HrRequest, res: Response) {
    res.json(await service.listPayrollRuns(requestedHotel(req, res), typeof req.query.month === "string" ? req.query.month : undefined));
  }

  async generatePayrollRun(req: HrRequest, res: Response) {
    res.status(201).json(await service.generatePayroll(req.body.month, requestedHotel(req, res), userFrom(res).id));
  }

  async transitionPayrollRun(req: HrRequest, res: Response) {
    const nextStatus = req.body.status;
    const role = String(userFrom(res).role || "").toUpperCase();
    if (["APPROVED", "PAID"].includes(String(nextStatus)) && !["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER"].includes(role)) {
      return res.status(403).json({ message: "A manager must approve and close payroll runs." });
    }
    res.json(await service.transitionPayrollRun(
      req.params.id,
      nextStatus,
      userFrom(res).id,
      req.body.paymentReference,
      req.body.note,
      requestedHotel(req, res),
    ));
  }

  async payrollComponents(req: HrRequest, res: Response) {
    res.json(await service.listPayrollComponents(requestedHotel(req, res), typeof req.query.employeeId === "string" ? req.query.employeeId : undefined));
  }

  async createPayrollComponent(req: HrRequest, res: Response) {
    res.status(201).json(await service.createPayrollComponent(req.body, requestedHotel(req, res)));
  }

  async deactivatePayrollComponent(req: HrRequest, res: Response) {
    res.json(await service.deactivatePayrollComponent(req.params.id, requestedHotel(req, res)));
  }

  async payrollStatutorySettings(req: HrRequest, res: Response) {
    res.json(await service.getPayrollStatutorySettings(requestedHotel(req, res)));
  }

  async savePayrollStatutorySettings(req: HrRequest, res: Response) {
    if (!canManagePayroll(res)) return res.status(403).json({ message: "HR or management permission is required to change statutory payroll settings." });
    res.json(await service.savePayrollStatutorySettings(req.body, requestedHotel(req, res)));
  }

  async payrollStatutoryProfiles(req: HrRequest, res: Response) {
    res.json(await service.listPayrollStatutoryProfiles(requestedHotel(req, res)));
  }

  async savePayrollStatutoryProfile(req: HrRequest, res: Response) {
    if (!canManagePayroll(res)) return res.status(403).json({ message: "HR or management permission is required to change employee statutory profiles." });
    res.json(await service.savePayrollStatutoryProfile(req.params.employeeId, req.body, requestedHotel(req, res)));
  }

  async payroll(req: HrRequest, res: Response) {
    res.json(await service.listPayroll(requestedHotel(req, res), typeof req.query.month === "string" ? req.query.month : undefined));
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

  async ownAttendance(req: HrRequest, res: Response) {
    res.json(await service.listOwnAttendance(userFrom(res).email, req.query.month));
  }

  async markOwnAttendance(req: HrRequest, res: Response) {
    res.status(201).json(await service.markOwnAttendance(userFrom(res).email, req.body.action));
  }

  async ownLeaveRequests(_req: HrRequest, res: Response) {
    res.json(await service.listOwnLeaveRequests(userFrom(res).email));
  }

  async createOwnLeaveRequest(req: HrRequest, res: Response) {
    res.status(201).json(await service.createOwnLeaveRequest(userFrom(res).email, req.body));
  }

  async ownPayslips(_req: HrRequest, res: Response) {
    res.json(await service.listOwnPayslips(userFrom(res).email));
  }

  async ownLetters(_req: HrRequest, res: Response) {
    res.json(await service.listOwnLetters(userFrom(res).email));
  }

  async employeeLetters(req: HrRequest, res: Response) {
    res.json(await service.listEmployeeLetters(
      requestedHotel(req, res),
      typeof req.query.employeeId === "string" ? req.query.employeeId : undefined,
    ));
  }

  async createEmployeeLetter(req: HrRequest, res: Response) {
    if (!canManageHr(res, "create")) {
      return res.status(403).json({ message: "HR create permission is required to issue employee letters." });
    }
    res.status(201).json(await service.createEmployeeLetter(req.body, requestedHotel(req, res), userFrom(res).id));
  }

  async setEmployeeLetterPublished(req: HrRequest, res: Response) {
    if (!canManageHr(res, "edit")) {
      return res.status(403).json({ message: "HR edit permission is required to change employee letter visibility." });
    }
    res.json(await service.setEmployeeLetterPublished(req.params.id, req.body.isPublished, requestedHotel(req, res)));
  }
}
