import { Router } from "express";
import { HrController } from "./hr.controller.js";

const controller = new HrController();
export const hrRoutes = Router();

hrRoutes.get("/payroll", (req, res, next) => void controller.payroll(req, res).catch(next));
hrRoutes.post("/payroll/generate", (req, res, next) => void controller.generatePayroll(req, res).catch(next));
hrRoutes.patch("/payroll/:id", (req, res, next) => void controller.updatePayroll(req, res).catch(next));

hrRoutes.get("/holidays", (req, res, next) => void controller.holidays(req, res).catch(next));
hrRoutes.post("/holidays", (req, res, next) => void controller.createHoliday(req, res).catch(next));
hrRoutes.patch("/holidays/:id", (req, res, next) => void controller.updateHoliday(req, res).catch(next));
hrRoutes.delete("/holidays/:id", (req, res, next) => void controller.deleteHoliday(req, res).catch(next));

hrRoutes.get("/leave", (req, res, next) => void controller.leaveRequests(req, res).catch(next));
hrRoutes.post("/leave", (req, res, next) => void controller.createLeaveRequest(req, res).catch(next));
hrRoutes.patch("/leave/:id", (req, res, next) => void controller.updateLeaveRequest(req, res).catch(next));

hrRoutes.get("/attendance", (req, res, next) => void controller.attendance(req, res).catch(next));
hrRoutes.post("/attendance", (req, res, next) => void controller.saveAttendance(req, res).catch(next));
