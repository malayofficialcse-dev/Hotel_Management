import { prisma } from "../employee/config/database.js";

class HrHttpError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}
const badRequest = (message: string) => new HrHttpError(message, 400);
const notFound = (message: string) => new HrHttpError(message, 404);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function requiredText(value: unknown, name: string, max = 500) {
  if (typeof value !== "string" || !value.trim()) throw badRequest(`${name} is required`);
  return value.trim().slice(0, max);
}

function dateValue(value: unknown, name: string) {
  if (typeof value !== "string" || !DATE.test(value)) throw badRequest(`${name} must be YYYY-MM-DD`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw badRequest(`${name} is not a valid date`);
  }
  return date;
}

function employeeId(value: unknown) {
  if (typeof value !== "string" || !UUID.test(value)) throw badRequest("employeeId must be a valid employee ID");
  return value;
}

async function requireEmployee(id: string, hotelId?: string) {
  const employee = await prisma.employee.findFirst({
    where: { id, ...(hotelId ? { hotelId } : {}) },
  });
  if (!employee) throw notFound("Employee not found");
  return employee;
}

async function employeesById(employeeIds: string[]) {
  const employees = await prisma.employee.findMany({ where: { id: { in: employeeIds } } });
  return new Map(employees.map((employee) => [employee.id, employee]));
}

export class HrService {
  async listPayroll(hotelId?: string, month?: string) {
    const rows = await prisma.payrollRecord.findMany({
      where: { ...(hotelId ? { hotelId } : {}), ...(month ? { payrollMonth: month } : {}) },
      orderBy: [{ payrollMonth: "desc" }, { createdAt: "desc" }],
    });
    const employees = await employeesById(rows.map((row) => row.employeeId));
    return rows.map((row) => ({ ...row, employee: employees.get(row.employeeId) || null }));
  }

  async generatePayroll(month: unknown, hotelId?: string) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw badRequest("month must be YYYY-MM");
    }
    const staff = await prisma.employee.findMany({
      where: { isActive: true, ...(hotelId ? { hotelId } : {}) },
    });
    await Promise.all(staff.map((employee) => {
      const salary = Math.max(0, Number(employee.salary || 0));
      return prisma.payrollRecord.upsert({
        where: { employeeId_payrollMonth: { employeeId: employee.id, payrollMonth: month } },
        create: {
          employeeId: employee.id,
          hotelId: employee.hotelId,
          payrollMonth: month,
          baseSalary: salary,
          allowances: 0,
          deductions: 0,
          netSalary: salary,
          status: "DRAFT",
        },
        update: {},
      });
    }));
    return this.listPayroll(hotelId, month);
  }

  async setPayrollStatus(id: string, status: unknown, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid payroll record ID");
    if (status !== "DRAFT" && status !== "PAID") throw badRequest("status must be DRAFT or PAID");
    const result = await prisma.payrollRecord.updateMany({
      where: { id, ...(hotelId ? { hotelId } : {}) },
      data: { status, paidAt: status === "PAID" ? new Date() : null },
    });
    if (!result.count) throw notFound("Payroll record not found");
    return prisma.payrollRecord.findUnique({ where: { id } });
  }

  listHolidays(hotelId?: string) {
    return prisma.holiday.findMany({
      where: { isActive: true, ...(hotelId ? { OR: [{ hotelId }, { hotelId: null }] } : {}) },
      orderBy: [{ date: "asc" }, { name: "asc" }],
    });
  }

  createHoliday(body: Record<string, unknown>, hotelId?: string) {
    const name = requiredText(body.name, "name", 160);
    const date = dateValue(body.date, "date");
    const type = typeof body.type === "string" && body.type.trim() ? body.type.trim().toUpperCase() : "PUBLIC";
    return prisma.holiday.create({
      data: {
        name,
        date,
        type,
        description: typeof body.description === "string" ? body.description.trim().slice(0, 1000) : null,
        hotelId: hotelId || null,
      },
    });
  }

  async updateHoliday(id: string, body: Record<string, unknown>, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid holiday ID");
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = requiredText(body.name, "name", 160);
    if (body.date !== undefined) data.date = dateValue(body.date, "date");
    if (body.type !== undefined) data.type = requiredText(body.type, "type", 32).toUpperCase();
    if (body.description !== undefined) data.description = typeof body.description === "string" ? body.description.trim().slice(0, 1000) : null;
    const result = await prisma.holiday.updateMany({ where: { id, ...(hotelId ? { hotelId } : {}) }, data });
    if (!result.count) throw notFound("Holiday not found");
    return prisma.holiday.findUnique({ where: { id } });
  }

  async deleteHoliday(id: string, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid holiday ID");
    const result = await prisma.holiday.updateMany({
      where: { id, ...(hotelId ? { hotelId } : {}) },
      data: { isActive: false },
    });
    if (!result.count) throw notFound("Holiday not found");
  }

  async listLeaveRequests(hotelId?: string, status?: string) {
    const rows = await prisma.leaveRequest.findMany({
      where: { ...(hotelId ? { hotelId } : {}), ...(status ? { status } : {}) },
      orderBy: [{ status: "asc" }, { startDate: "asc" }],
    });
    const employees = await employeesById(rows.map((row) => row.employeeId));
    return rows.map((row) => ({ ...row, employee: employees.get(row.employeeId) || null }));
  }

  async createLeaveRequest(body: Record<string, unknown>, hotelId?: string) {
    const id = employeeId(body.employeeId);
    const employee = await requireEmployee(id, hotelId);
    const startDate = dateValue(body.startDate, "startDate");
    const endDate = dateValue(body.endDate, "endDate");
    if (endDate < startDate) throw badRequest("endDate must be on or after startDate");
    const leaveType = requiredText(body.leaveType, "leaveType", 32).toUpperCase();
    const days = Math.floor((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1;
    return prisma.leaveRequest.create({
      data: {
        employeeId: id,
        hotelId: employee.hotelId,
        leaveType,
        startDate,
        endDate,
        days,
        reason: typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : null,
      },
    });
  }

  async setLeaveStatus(id: string, status: unknown, reviewerId?: string, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid leave request ID");
    if (!new Set(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).has(String(status))) {
      throw badRequest("Invalid leave status");
    }
    const result = await prisma.leaveRequest.updateMany({
      where: { id, ...(hotelId ? { hotelId } : {}) },
      data: {
        status: String(status),
        reviewedBy: reviewerId && UUID.test(reviewerId) ? reviewerId : null,
        reviewedAt: status === "PENDING" ? null : new Date(),
      },
    });
    if (!result.count) throw notFound("Leave request not found");
    const row = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!row) throw notFound("Leave request not found");
    const employee = await requireEmployee(row.employeeId);
    return { ...row, employee };
  }

  async listAttendance(date: unknown, hotelId?: string) {
    const day = dateValue(date, "date");
    const rows = await prisma.attendanceRecord.findMany({
      where: { date: day, ...(hotelId ? { hotelId } : {}) },
      orderBy: { createdAt: "asc" },
    });
    const employees = await employeesById(rows.map((row) => row.employeeId));
    return rows.map((row) => ({ ...row, employee: employees.get(row.employeeId) || null }));
  }

  async saveAttendance(body: Record<string, unknown>, hotelId?: string) {
    const id = employeeId(body.employeeId);
    const employee = await requireEmployee(id, hotelId);
    const date = dateValue(body.date, "date");
    const status = requiredText(body.status, "status", 16).toUpperCase();
    if (!new Set(["PRESENT", "ABSENT", "LATE", "REMOTE", "ON_LEAVE"]).has(status)) {
      throw badRequest("Invalid attendance status");
    }
    const checkInAt = typeof body.checkInAt === "string" && body.checkInAt ? new Date(body.checkInAt) : null;
    const checkOutAt = typeof body.checkOutAt === "string" && body.checkOutAt ? new Date(body.checkOutAt) : null;
    if ((checkInAt && Number.isNaN(checkInAt.getTime())) || (checkOutAt && Number.isNaN(checkOutAt.getTime()))) {
      throw badRequest("Check-in and check-out must be valid date times");
    }
    if (checkInAt && checkOutAt && checkOutAt < checkInAt) {
      throw badRequest("Check-out cannot be before check-in");
    }
    return prisma.attendanceRecord.upsert({
      where: { employeeId_date: { employeeId: id, date } },
      create: {
        employeeId: id,
        hotelId: employee.hotelId,
        date,
        status,
        checkInAt,
        checkOutAt,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : null,
      },
      update: {
        status,
        checkInAt,
        checkOutAt,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : null,
      },
    });
  }
}
