import { prisma } from "../employee/config/database.js";

class HrHttpError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}
const badRequest = (message: string) => new HrHttpError(message, 400);
const notFound = (message: string) => new HrHttpError(message, 404);
const conflict = (message: string) => new HrHttpError(message, 409);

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

async function requireEmployeeByEmail(email: unknown) {
  if (typeof email !== "string" || !email.trim()) {
    throw new HrHttpError("Authenticated employee email is required", 401);
  }
  const employees = await prisma.employee.findMany({
    where: { email: { equals: email.trim(), mode: "insensitive" }, isActive: true },
    take: 2,
  });
  if (employees.length > 1) {
    throw conflict("Multiple active employee records use this email. Contact HR to correct the records.");
  }
  if (!employees[0]) throw notFound("No active employee record is linked to this account");
  return employees[0];
}

async function employeesById(employeeIds: string[]) {
  const employees = await prisma.employee.findMany({ where: { id: { in: employeeIds } } });
  return new Map(employees.map((employee) => [employee.id, employee]));
}

export class HrService {
  private defaultStatutorySettings(hotelId?: string) {
    return {
      scopeKey: hotelId || "PORTFOLIO", hotelId: hotelId || null, jurisdiction: null,
      pfEnabled: false, pfEmployeeRate: 12, pfEmployerRate: 12, pfWageCeiling: 15000, pfApplyAboveCeiling: false,
      esiEnabled: false, esiEmployeeRate: 0.75, esiEmployerRate: 3.25, esiWageCeiling: 21000, esiLowWageDailyExemption: 176,
      professionalTaxEnabled: false, professionalTaxSlabs: [], medicalInsuranceEnabled: false, medicalInsuranceEmployerRate: 0,
    };
  }

  async getPayrollStatutorySettings(hotelId?: string) {
    const settings = await prisma.payrollStatutorySettings.findUnique({ where: { scopeKey: hotelId || "PORTFOLIO" } });
    return settings || this.defaultStatutorySettings(hotelId);
  }

  async savePayrollStatutorySettings(body: Record<string, unknown>, hotelId?: string) {
    const defaults = this.defaultStatutorySettings(hotelId);
    const percent = (key: string, fallback: number) => {
      const value = body[key] === undefined ? fallback : Number(body[key]);
      if (!Number.isFinite(value) || value < 0 || value > 100) throw badRequest(`${key} must be from 0 to 100`);
      return value;
    };
    const nonnegative = (key: string, fallback: number) => {
      const value = body[key] === undefined ? fallback : Number(body[key]);
      if (!Number.isFinite(value) || value < 0) throw badRequest(`${key} must be zero or greater`);
      return value;
    };
    const rawSlabs = body.professionalTaxSlabs ?? defaults.professionalTaxSlabs;
    if (!Array.isArray(rawSlabs) || rawSlabs.some((slab) => {
      if (!slab || typeof slab !== "object") return true;
      const item = slab as Record<string, unknown>;
      return !Number.isFinite(Number(item.minSalary)) || Number(item.minSalary) < 0 || (item.maxSalary !== null && item.maxSalary !== undefined && (!Number.isFinite(Number(item.maxSalary)) || Number(item.maxSalary) < Number(item.minSalary))) || !Number.isFinite(Number(item.amount)) || Number(item.amount) < 0 || (item.februaryAmount !== null && item.februaryAmount !== undefined && (!Number.isFinite(Number(item.februaryAmount)) || Number(item.februaryAmount) < 0));
    })) throw badRequest("Professional tax slabs must contain valid salary ranges and amounts.");
    const data = {
      hotelId: hotelId || null,
      jurisdiction: typeof body.jurisdiction === "string" && body.jurisdiction.trim() ? body.jurisdiction.trim().slice(0, 80) : null,
      pfEnabled: body.pfEnabled === true, pfEmployeeRate: percent("pfEmployeeRate", defaults.pfEmployeeRate), pfEmployerRate: percent("pfEmployerRate", defaults.pfEmployerRate), pfWageCeiling: nonnegative("pfWageCeiling", defaults.pfWageCeiling), pfApplyAboveCeiling: body.pfApplyAboveCeiling === true,
      esiEnabled: body.esiEnabled === true, esiEmployeeRate: percent("esiEmployeeRate", defaults.esiEmployeeRate), esiEmployerRate: percent("esiEmployerRate", defaults.esiEmployerRate), esiWageCeiling: nonnegative("esiWageCeiling", defaults.esiWageCeiling), esiLowWageDailyExemption: nonnegative("esiLowWageDailyExemption", defaults.esiLowWageDailyExemption),
      professionalTaxEnabled: body.professionalTaxEnabled === true, professionalTaxSlabs: rawSlabs as object[],
      medicalInsuranceEnabled: body.medicalInsuranceEnabled === true, medicalInsuranceEmployerRate: percent("medicalInsuranceEmployerRate", defaults.medicalInsuranceEmployerRate),
    };
    return prisma.payrollStatutorySettings.upsert({ where: { scopeKey: hotelId || "PORTFOLIO" }, create: { ...data, scopeKey: hotelId || "PORTFOLIO" }, update: data });
  }

  async listPayrollStatutoryProfiles(hotelId?: string) {
    const staff = await prisma.employee.findMany({ where: { isActive: true, ...(hotelId ? { hotelId } : {}) }, include: { statutoryProfile: true }, orderBy: { name: "asc" } });
    return staff.map(({ statutoryProfile, ...employee }) => ({ ...(statutoryProfile || { pfEnrolled: false, esiInsured: false, esiCoverageContinues: false, esiEmployeeExempt: false, medicalInsuranceAmount: 0 }), employeeId: employee.id, employee }));
  }

  async savePayrollStatutoryProfile(employeeIdValue: string, body: Record<string, unknown>, hotelId?: string) {
    const id = employeeId(employeeIdValue);
    const employee = await requireEmployee(id, hotelId);
    const amount = Number(body.medicalInsuranceAmount ?? 0);
    const pfWageOverride = body.pfWageOverride === null || body.pfWageOverride === "" || body.pfWageOverride === undefined ? null : Number(body.pfWageOverride);
    const esiWageOverride = body.esiWageOverride === null || body.esiWageOverride === "" || body.esiWageOverride === undefined ? null : Number(body.esiWageOverride);
    if (!Number.isFinite(amount) || amount < 0 || (pfWageOverride !== null && (!Number.isFinite(pfWageOverride) || pfWageOverride < 0)) || (esiWageOverride !== null && (!Number.isFinite(esiWageOverride) || esiWageOverride < 0))) throw badRequest("Payroll profile amounts must be zero or greater.");
    const data = { pfEnrolled: body.pfEnrolled === true, pfWageOverride, providentFundNumber: typeof body.providentFundNumber === "string" ? body.providentFundNumber.trim().slice(0, 32) || null : null, esiInsured: body.esiInsured === true, esiCoverageContinues: body.esiCoverageContinues === true, esiWageOverride, esiInsuranceNumber: typeof body.esiInsuranceNumber === "string" ? body.esiInsuranceNumber.trim().slice(0, 32) || null : null, esiEmployeeExempt: body.esiEmployeeExempt === true, medicalInsuranceAmount: amount };
    return prisma.payrollStatutoryProfile.upsert({ where: { employeeId: employee.id }, create: { employeeId: employee.id, ...data }, update: data });
  }

  async listPayrollRuns(hotelId?: string, month?: string) {
    const runs = await prisma.payrollRun.findMany({
      where: { ...(hotelId ? { hotelId } : {}), ...(month ? { payrollMonth: month } : {}) },
      include: { records: true, events: { orderBy: { createdAt: "asc" } } },
      orderBy: [{ payrollMonth: "desc" }, { createdAt: "desc" }],
    });
    const employees = await employeesById(runs.flatMap((run) => run.records.map((record) => record.employeeId)));
    return runs.map((run) => ({
      ...run,
      records: run.records.map((record) => ({ ...record, employee: employees.get(record.employeeId) || null })),
    }));
  }

  async getPayrollRun(id: string) {
    const run = await prisma.payrollRun.findUnique({
      where: { id },
      include: { records: true, events: { orderBy: { createdAt: "asc" } } },
    });
    if (!run) throw notFound("Payroll run not found");
    const employees = await employeesById(run.records.map((record) => record.employeeId));
    return { ...run, records: run.records.map((record) => ({ ...record, employee: employees.get(record.employeeId) || null })) };
  }

  async listPayroll(hotelId?: string, month?: string) {
    const rows = await prisma.payrollRecord.findMany({
      where: { ...(hotelId ? { hotelId } : {}), ...(month ? { payrollMonth: month } : {}) },
      orderBy: [{ payrollMonth: "desc" }, { createdAt: "desc" }],
    });
    const employees = await employeesById(rows.map((row) => row.employeeId));
    return rows.map((row) => ({ ...row, employee: employees.get(row.employeeId) || null }));
  }

  async listOwnPayslips(email: unknown) {
    const employee = await requireEmployeeByEmail(email);
    return prisma.payrollRecord.findMany({
      where: { employeeId: employee.id, status: "PAID" },
      include: { employee: { select: { name: true, employeeCode: true, email: true } } },
      orderBy: { payrollMonth: "desc" },
    });
  }

  async generatePayroll(month: unknown, hotelId?: string, actorId?: string, employeeScopeIds?: string[]): Promise<unknown> {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw badRequest("month must be YYYY-MM");
    }
    if (!hotelId && !employeeScopeIds) {
      const active = await prisma.employee.findMany({ where: { isActive: true }, select: { id: true, hotelId: true } });
      const groups = new Map<string, { hotelId?: string; employeeIds: string[] }>();
      for (const employee of active) {
        const key = employee.hotelId || "PORTFOLIO";
        const group = groups.get(key) || { hotelId: employee.hotelId || undefined, employeeIds: [] };
        group.employeeIds.push(employee.id);
        groups.set(key, group);
      }
      if (!groups.size) throw badRequest("No active employees are assigned to this payroll scope.");
      return Promise.all([...groups.values()].map((group) => this.generatePayroll(month, group.hotelId, actorId, group.employeeIds)));
    }
    const scopeKey = hotelId || "PORTFOLIO";
    const existingRun = await prisma.payrollRun.findUnique({ where: { scopeKey_payrollMonth: { scopeKey, payrollMonth: month } } });
    if (existingRun) return this.getPayrollRun(existingRun.id);

    const [year, monthNumber] = month.split("-").map(Number);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const nextMonth = new Date(Date.UTC(year, monthNumber, 1));
    const monthEnd = new Date(nextMonth.getTime() - 86_400_000);
    const daysInMonth = monthEnd.getUTCDate();
    const staff = await prisma.employee.findMany({
      where: { isActive: true, ...(hotelId ? { hotelId } : {}), ...(employeeScopeIds ? { id: { in: employeeScopeIds } } : {}) },
    });
    if (!staff.length) throw badRequest("No active employees are assigned to this payroll scope.");
    const missingSalary = staff.filter((employee) => !Number.isFinite(Number(employee.salary)) || Number(employee.salary) <= 0);
    if (missingSalary.length) {
      throw badRequest(`Set a positive monthly salary for ${missingSalary.map((employee) => employee.name).join(", ")} before generating payroll.`);
    }

    const employeeIds = staff.map((employee) => employee.id);
    const [components, attendance, approvedLeave, statutorySettings, statutoryProfiles] = await Promise.all([
      prisma.employeePayrollComponent.findMany({
        where: { employeeId: { in: employeeIds }, isActive: true, isRecurring: true, effectiveFrom: { lt: nextMonth }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: monthStart } }] },
      }),
      prisma.attendanceRecord.findMany({ where: { employeeId: { in: employeeIds }, date: { gte: monthStart, lt: nextMonth }, status: "ABSENT" } }),
      prisma.leaveRequest.findMany({ where: { employeeId: { in: employeeIds }, status: "APPROVED", leaveType: "UNPAID", startDate: { lte: monthEnd }, endDate: { gte: monthStart } } }),
      this.getPayrollStatutorySettings(hotelId),
      prisma.payrollStatutoryProfile.findMany({ where: { employeeId: { in: employeeIds } } }),
    ]);
    const profileByEmployee = new Map(statutoryProfiles.map((profile) => [profile.employeeId, profile]));
    const unpaidDateKeys = new Map<string, Set<string>>();
    const keyFor = (date: Date) => date.toISOString().slice(0, 10);
    for (const leave of approvedLeave) {
      const days = unpaidDateKeys.get(leave.employeeId) || new Set<string>();
      const cursor = new Date(Math.max(leave.startDate.getTime(), monthStart.getTime()));
      const through = new Date(Math.min(leave.endDate.getTime(), monthEnd.getTime()));
      for (let day = cursor; day <= through; day = new Date(day.getTime() + 86_400_000)) days.add(keyFor(day));
      unpaidDateKeys.set(leave.employeeId, days);
    }
    for (const record of attendance) {
      const days = unpaidDateKeys.get(record.employeeId) || new Set<string>();
      days.add(keyFor(record.date));
      unpaidDateKeys.set(record.employeeId, days);
    }

    const computed = staff.map((employee) => {
      const unpaidDays = Math.min(daysInMonth, unpaidDateKeys.get(employee.id)?.size || 0);
      const paidDays = daysInMonth - unpaidDays;
      const payRatio = paidDays / daysInMonth;
      const baseSalary = Number(employee.salary);
      const earningsBreakdown = [{ name: "Base salary", amount: Math.round(baseSalary * payRatio * 100) / 100, taxable: true }];
      const deductionsBreakdown: { name: string; amount: number; taxable: boolean }[] = [];
      const employerContributionsBreakdown: { name: string; amount: number; taxable: boolean }[] = [];
      for (const component of components.filter((item) => item.employeeId === employee.id)) {
        const rawAmount = component.calculation === "PERCENTAGE" ? baseSalary * component.amount / 100 : component.amount;
        const amount = Math.round(rawAmount * payRatio * 100) / 100;
        if (amount <= 0) continue;
        const target = component.kind === "EARNING" ? earningsBreakdown : deductionsBreakdown;
        target.push({ name: component.name, amount, taxable: component.isTaxable });
      }
      const profile = profileByEmployee.get(employee.id);
      const monthlyGross = earningsBreakdown.reduce((sum, item) => sum + item.amount, 0);
      const statutory = (name: string, amount: number, target: typeof deductionsBreakdown) => {
        const rounded = Math.round(amount);
        if (rounded > 0) target.push({ name, amount: rounded, taxable: false });
      };
      if (statutorySettings.pfEnabled && profile?.pfEnrolled) {
        const pfWages = Math.max(0, (profile.pfWageOverride ?? baseSalary) * payRatio);
        const contributionWages = statutorySettings.pfApplyAboveCeiling ? pfWages : Math.min(pfWages, statutorySettings.pfWageCeiling);
        statutory("Employee provident fund (PF)", contributionWages * statutorySettings.pfEmployeeRate / 100, deductionsBreakdown);
        statutory("Employer provident fund (PF)", contributionWages * statutorySettings.pfEmployerRate / 100, employerContributionsBreakdown);
      }
      if (statutorySettings.esiEnabled && profile?.esiInsured) {
        const esiWages = Math.max(0, (profile.esiWageOverride ?? monthlyGross) * payRatio);
        if (esiWages <= statutorySettings.esiWageCeiling || profile.esiCoverageContinues) {
          const esiEmployee = Math.round(esiWages * statutorySettings.esiEmployeeRate / 100);
          const lowWageExemptionApplies = paidDays > 0 && esiWages / paidDays <= statutorySettings.esiLowWageDailyExemption;
          if (!profile.esiEmployeeExempt && !lowWageExemptionApplies) statutory("Employee state insurance (ESI)", esiEmployee, deductionsBreakdown);
          statutory("Employer state insurance (ESI)", esiWages * statutorySettings.esiEmployerRate / 100, employerContributionsBreakdown);
        }
      }
      if (statutorySettings.professionalTaxEnabled) {
        const slabs = Array.isArray(statutorySettings.professionalTaxSlabs) ? statutorySettings.professionalTaxSlabs as { minSalary: number; maxSalary: number | null; amount: number; februaryAmount?: number | null }[] : [];
        const slab = slabs.find((item) => monthlyGross >= Number(item.minSalary) && (item.maxSalary == null || monthlyGross <= Number(item.maxSalary)));
        const amount = slab ? (month.endsWith("-02") ? slab.februaryAmount ?? slab.amount : slab.amount) : 0;
        statutory("Professional tax (PT)", Number(amount || 0), deductionsBreakdown);
      }
      if (statutorySettings.medicalInsuranceEnabled) {
        statutory("Medical insurance premium", (profile?.medicalInsuranceAmount || 0) * payRatio, deductionsBreakdown);
        if (statutorySettings.medicalInsuranceEmployerRate > 0) statutory("Employer medical insurance contribution", monthlyGross * statutorySettings.medicalInsuranceEmployerRate / 100, employerContributionsBreakdown);
      }
      const allowances = earningsBreakdown.slice(1).reduce((sum, item) => sum + item.amount, 0);
      const deductions = deductionsBreakdown.reduce((sum, item) => sum + item.amount, 0);
      const gross = earningsBreakdown.reduce((sum, item) => sum + item.amount, 0);
      return {
        employeeId: employee.id,
        hotelId: employee.hotelId,
        payrollMonth: month,
        baseSalary,
        allowances,
        deductions,
        netSalary: Math.round((gross - deductions) * 100) / 100,
        workingDays: daysInMonth,
        paidDays,
        unpaidDays,
        earningsBreakdown,
        deductionsBreakdown,
        employerContributionsBreakdown,
        status: "DRAFT",
      };
    });
    const grossTotal = Math.round(computed.reduce((sum, row) => sum + row.baseSalary * row.paidDays / row.workingDays + row.allowances, 0) * 100) / 100;
    const deductionsTotal = Math.round(computed.reduce((sum, row) => sum + row.deductions, 0) * 100) / 100;
    const netTotal = Math.round(computed.reduce((sum, row) => sum + row.netSalary, 0) * 100) / 100;
    const employerCostTotal = Math.round(computed.reduce((sum, row) => sum + row.baseSalary * row.paidDays / row.workingDays + row.allowances + row.employerContributionsBreakdown.reduce((total, item) => total + item.amount, 0), 0) * 100) / 100;

    try {
      await prisma.$transaction(async (tx) => {
        const run = await tx.payrollRun.create({
          data: { scopeKey, hotelId: hotelId || null, payrollMonth: month, status: "DRAFT", employeeCount: computed.length, grossTotal, deductionsTotal, netTotal, employerCostTotal, createdBy: actorId && UUID.test(actorId) ? actorId : null },
        });
        await tx.payrollRecord.createMany({ data: computed.map((row) => ({ ...row, payrollRunId: run.id })) });
        await tx.payrollRunEvent.create({ data: { payrollRunId: run.id, actorId: actorId && UUID.test(actorId) ? actorId : null, toStatus: "DRAFT", note: "Payroll run generated." } });
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        const concurrentRun = await prisma.payrollRun.findUnique({ where: { scopeKey_payrollMonth: { scopeKey, payrollMonth: month } } });
        if (concurrentRun) return this.getPayrollRun(concurrentRun.id);
      }
      throw error;
    }
    const createdRun = await prisma.payrollRun.findUnique({ where: { scopeKey_payrollMonth: { scopeKey, payrollMonth: month } } });
    if (!createdRun) throw notFound("Generated payroll run could not be loaded");
    return this.getPayrollRun(createdRun.id);
  }

  async transitionPayrollRun(id: string, nextStatus: unknown, actorId?: string, paymentReference?: unknown, note?: unknown, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid payroll run ID");
    const run = await prisma.payrollRun.findFirst({ where: { id, ...(hotelId ? { hotelId } : {}) } });
    if (!run) throw notFound("Payroll run not found");
    const allowed: Record<string, string[]> = {
      DRAFT: ["SUBMITTED"],
      SUBMITTED: ["APPROVED", "REJECTED"],
      REJECTED: ["SUBMITTED"],
      APPROVED: ["PAID"],
      PAID: [],
    };
    if (typeof nextStatus !== "string" || !allowed[run.status]?.includes(nextStatus)) {
      throw badRequest(`Cannot move payroll run from ${run.status} to ${String(nextStatus)}.`);
    }
    if (nextStatus === "APPROVED" && actorId && run.submittedBy === actorId) {
      throw badRequest("The person who submitted payroll cannot approve the same run.");
    }
    const reference = nextStatus === "PAID" ? requiredText(paymentReference, "paymentReference", 128) : undefined;
    if (nextStatus === "APPROVED" && run.employeeCount === 0) throw badRequest("An empty payroll run cannot be approved.");
    const now = new Date();
    const data = {
      status: nextStatus,
      ...(nextStatus === "SUBMITTED" ? { submittedBy: actorId && UUID.test(actorId) ? actorId : null, submittedAt: now } : {}),
      ...(nextStatus === "APPROVED" ? { approvedBy: actorId && UUID.test(actorId) ? actorId : null, approvedAt: now } : {}),
      ...(nextStatus === "PAID" ? { paidBy: actorId && UUID.test(actorId) ? actorId : null, paidAt: now, paymentReference: reference } : {}),
      ...(nextStatus === "REJECTED" ? { approvedBy: null, approvedAt: null } : {}),
    };
    await prisma.$transaction(async (tx) => {
      const updated = await tx.payrollRun.updateMany({ where: { id, status: run.status }, data });
      if (!updated.count) throw badRequest("This payroll run changed while you were processing it. Refresh and try again.");
      await tx.payrollRecord.updateMany({ where: { payrollRunId: id }, data: { status: nextStatus === "REJECTED" ? "DRAFT" : nextStatus, ...(nextStatus === "PAID" ? { paidAt: now } : {}) } });
      await tx.payrollRunEvent.create({
        data: { payrollRunId: id, actorId: actorId && UUID.test(actorId) ? actorId : null, fromStatus: run.status, toStatus: nextStatus, note: typeof note === "string" && note.trim() ? note.trim().slice(0, 1000) : reference ? `Payment reference: ${reference}` : null },
      });
    });
    return this.getPayrollRun(id);
  }

  async listPayrollComponents(hotelId?: string, employeeIdValue?: string) {
    const whereEmployee = employeeIdValue ? { id: employeeId(employeeIdValue), ...(hotelId ? { hotelId } : {}) } : { ...(hotelId ? { hotelId } : {}) };
    const employees = await prisma.employee.findMany({ where: whereEmployee, select: { id: true } });
    const rows = await prisma.employeePayrollComponent.findMany({
      where: { employeeId: { in: employees.map((employee) => employee.id) }, isActive: true },
      include: { employee: true },
      orderBy: [{ employeeId: "asc" }, { name: "asc" }],
    });
    return rows;
  }

  async createPayrollComponent(body: Record<string, unknown>, hotelId?: string) {
    const id = employeeId(body.employeeId);
    const employee = await requireEmployee(id, hotelId);
    const name = requiredText(body.name, "name", 120);
    const kind = requiredText(body.kind, "kind", 16).toUpperCase();
    const calculation = typeof body.calculation === "string" ? body.calculation.toUpperCase() : "FIXED";
    const amount = Number(body.amount);
    if (!new Set(["EARNING", "DEDUCTION"]).has(kind)) throw badRequest("kind must be EARNING or DEDUCTION");
    if (!new Set(["FIXED", "PERCENTAGE"]).has(calculation)) throw badRequest("calculation must be FIXED or PERCENTAGE");
    if (!Number.isFinite(amount) || amount < 0 || (calculation === "PERCENTAGE" && amount > 100)) throw badRequest("amount must be valid for the selected calculation");
    const effectiveFrom = body.effectiveFrom ? dateValue(body.effectiveFrom, "effectiveFrom") : new Date(new Date().toISOString().slice(0, 10));
    const effectiveTo = body.effectiveTo ? dateValue(body.effectiveTo, "effectiveTo") : null;
    if (effectiveTo && effectiveTo < effectiveFrom) throw badRequest("effectiveTo must be on or after effectiveFrom");
    return prisma.employeePayrollComponent.create({
      data: { employeeId: employee.id, name, kind, calculation, amount, isTaxable: body.isTaxable !== false, isRecurring: body.isRecurring !== false, effectiveFrom, effectiveTo },
    });
  }

  async deactivatePayrollComponent(id: string, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid payroll component ID");
    const component = await prisma.employeePayrollComponent.findFirst({ where: { id, ...(hotelId ? { employee: { hotelId } } : {}) } });
    if (!component) throw notFound("Payroll component not found");
    return prisma.employeePayrollComponent.update({ where: { id }, data: { isActive: false } });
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

  async listOwnLeaveRequests(email: unknown) {
    const employee = await requireEmployeeByEmail(email);
    return prisma.leaveRequest.findMany({
      where: { employeeId: employee.id },
      orderBy: [{ createdAt: "desc" }],
    });
  }

  async createOwnLeaveRequest(email: unknown, body: Record<string, unknown>) {
    const employee = await requireEmployeeByEmail(email);
    return this.createLeaveRequest({ ...body, employeeId: employee.id }, employee.hotelId || undefined);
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

  async listOwnAttendance(email: unknown, monthValue: unknown) {
    const employee = await requireEmployeeByEmail(email);
    if (typeof monthValue !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthValue)) {
      throw badRequest("month must be YYYY-MM");
    }
    const [year, month] = monthValue.split("-").map(Number);
    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const nextMonth = new Date(Date.UTC(year, month, 1));
    return prisma.attendanceRecord.findMany({
      where: { employeeId: employee.id, date: { gte: startDate, lt: nextMonth } },
      orderBy: { date: "desc" },
    });
  }

  async markOwnAttendance(email: unknown, actionValue: unknown) {
    const employee = await requireEmployeeByEmail(email);
    if (actionValue !== "CHECK_IN" && actionValue !== "CHECK_OUT") {
      throw badRequest("action must be CHECK_IN or CHECK_OUT");
    }
    const date = dateValue(new Date().toISOString().slice(0, 10), "date");
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const current = await tx.attendanceRecord.findUnique({
        where: { employeeId_date: { employeeId: employee.id, date } },
      });

      if (actionValue === "CHECK_IN") {
        if (current?.checkInAt) throw conflict("You have already checked in today");
        if (current) {
          return tx.attendanceRecord.update({
            where: { id: current.id },
            data: { status: "PRESENT", checkInAt: now },
          });
        }
        return tx.attendanceRecord.create({
          data: { employeeId: employee.id, hotelId: employee.hotelId, date, status: "PRESENT", checkInAt: now },
        });
      }

      if (!current?.checkInAt) throw badRequest("Check in before checking out");
      if (current.checkOutAt) throw conflict("You have already checked out today");
      return tx.attendanceRecord.update({
        where: { id: current.id },
        data: { checkOutAt: now },
      });
    });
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

  async listEmployeeLetters(hotelId?: string, employeeIdValue?: string) {
    return prisma.employeeLetter.findMany({
      where: {
        ...(employeeIdValue ? { employeeId: employeeId(employeeIdValue) } : {}),
        ...(hotelId ? { employee: { hotelId } } : {}),
      },
      include: { employee: true },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    });
  }

  async listOwnLetters(email: unknown) {
    const employee = await requireEmployeeByEmail(email);
    return prisma.employeeLetter.findMany({
      where: { employeeId: employee.id, isPublished: true },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    });
  }

  async createEmployeeLetter(body: Record<string, unknown>, hotelId?: string, actorId?: string) {
    const id = employeeId(body.employeeId);
    const employee = await requireEmployee(id, hotelId);
    const type = requiredText(body.type, "type", 32).toUpperCase();
    if (!new Set(["OFFER", "APPOINTMENT", "RELIEVING", "EXPERIENCE", "PROMOTION", "OTHER"]).has(type)) {
      throw badRequest("type must be OFFER, APPOINTMENT, RELIEVING, EXPERIENCE, PROMOTION, or OTHER");
    }
    return prisma.employeeLetter.create({
      data: {
        employeeId: employee.id,
        type,
        title: requiredText(body.title, "title", 160),
        issueDate: dateValue(body.issueDate, "issueDate"),
        content: requiredText(body.content, "content", 30000),
        isPublished: body.isPublished !== false,
        createdBy: actorId && UUID.test(actorId) ? actorId : null,
      },
      include: { employee: true },
    });
  }

  async setEmployeeLetterPublished(id: string, isPublished: unknown, hotelId?: string) {
    if (!UUID.test(id)) throw badRequest("Invalid employee letter ID");
    if (typeof isPublished !== "boolean") throw badRequest("isPublished must be true or false");
    const result = await prisma.employeeLetter.updateMany({
      where: { id, ...(hotelId ? { employee: { hotelId } } : {}) },
      data: { isPublished },
    });
    if (!result.count) throw notFound("Employee letter not found");
    return prisma.employeeLetter.findUnique({ where: { id }, include: { employee: true } });
  }
}
