import { Router } from "express";
import { HrController } from "./hr.controller.js";

const controller = new HrController();
export const hrRoutes = Router();

hrRoutes.get("/payroll", (req, res, next) => void controller.payroll(req, res).catch(next));
hrRoutes.get("/payroll/runs", (req, res, next) => void controller.payrollRuns(req, res).catch(next));
hrRoutes.post("/payroll/runs/generate", (req, res, next) => void controller.generatePayrollRun(req, res).catch(next));
hrRoutes.patch("/payroll/runs/:id/status", (req, res, next) => void controller.transitionPayrollRun(req, res).catch(next));
hrRoutes.get("/payroll/components", (req, res, next) => void controller.payrollComponents(req, res).catch(next));
hrRoutes.post("/payroll/components", (req, res, next) => void controller.createPayrollComponent(req, res).catch(next));
hrRoutes.delete("/payroll/components/:id", (req, res, next) => void controller.deactivatePayrollComponent(req, res).catch(next));
hrRoutes.get("/payroll/settings", (req, res, next) => void controller.payrollStatutorySettings(req, res).catch(next));
hrRoutes.put("/payroll/settings", (req, res, next) => void controller.savePayrollStatutorySettings(req, res).catch(next));
hrRoutes.get("/payroll/profiles", (req, res, next) => void controller.payrollStatutoryProfiles(req, res).catch(next));
hrRoutes.put("/payroll/profiles/:employeeId", (req, res, next) => void controller.savePayrollStatutoryProfile(req, res).catch(next));

hrRoutes.get("/holidays", (req, res, next) => void controller.holidays(req, res).catch(next));
hrRoutes.post("/holidays", (req, res, next) => void controller.createHoliday(req, res).catch(next));
hrRoutes.patch("/holidays/:id", (req, res, next) => void controller.updateHoliday(req, res).catch(next));
hrRoutes.delete("/holidays/:id", (req, res, next) => void controller.deleteHoliday(req, res).catch(next));

hrRoutes.get("/leave", (req, res, next) => void controller.leaveRequests(req, res).catch(next));
hrRoutes.post("/leave", (req, res, next) => void controller.createLeaveRequest(req, res).catch(next));
hrRoutes.patch("/leave/:id", (req, res, next) => void controller.updateLeaveRequest(req, res).catch(next));

hrRoutes.get("/attendance", (req, res, next) => void controller.attendance(req, res).catch(next));
hrRoutes.post("/attendance", (req, res, next) => void controller.saveAttendance(req, res).catch(next));
