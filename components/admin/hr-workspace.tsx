"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, type AdminEmployee, type AdminHotel, type AdminPayrollRecord, type AdminPayrollRun, type AdminPayrollComponent, type AttendanceRecord, type EmployeeLetter, type EmployeeLetterType, type HrHoliday, type LeaveRequest, type PayrollRunStatus, type PayrollStatutorySettings, type PayrollStatutoryProfile } from "@/lib/api-client";
import { exportToExcel } from "@/lib/export-excel";
import { canPerform, getEffectivePermissions } from "@/lib/rbac";
import type { AdminSection } from "./admin-data";

type HrSection = Extract<AdminSection, "payroll" | "holidays" | "leave" | "attendance" | "letters">;
type AttendanceDraft = { status: AttendanceRecord["status"]; checkIn: string; checkOut: string; notes: string };

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function currentMonth() {
  return todayKey().slice(0, 7);
}

function money(value: number) {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function dateLabel(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function timeInput(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function recordTime(date: string, time: string) {
  return time ? new Date(`${date}T${time}:00`).toISOString() : undefined;
}

const titles: Record<HrSection, { title: string; description: string }> = {
  payroll: { title: "Employee payroll", description: "Generate monthly payroll from employee salaries and track payment status." },
  holidays: { title: "Holiday list", description: "Maintain property holidays and portfolio-wide holidays." },
  leave: { title: "Leave management", description: "Review employee leave requests and record approvals." },
  attendance: { title: "Attendance management", description: "Record daily attendance, check-in, and check-out for your team." },
  letters: { title: "Employee letters", description: "Issue and publish official employee letters for self-service access." },
};

export function HrWorkspace({ section }: { section: HrSection }) {
  const [employees, setEmployees] = useState<AdminEmployee[]>([]);
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [payroll, setPayroll] = useState<AdminPayrollRecord[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<AdminPayrollRun[]>([]);
  const [payrollComponents, setPayrollComponents] = useState<AdminPayrollComponent[]>([]);
  const [statutoryProfiles, setStatutoryProfiles] = useState<(PayrollStatutoryProfile & { employee: AdminEmployee })[]>([]);
  const [statutoryHotelId, setStatutoryHotelId] = useState("");
  const [statutorySettings, setStatutorySettings] = useState<PayrollStatutorySettings>({ pfEnabled: false, pfEmployeeRate: 12, pfEmployerRate: 12, pfWageCeiling: 15000, pfApplyAboveCeiling: false, esiEnabled: false, esiEmployeeRate: 0.75, esiEmployerRate: 3.25, esiWageCeiling: 21000, esiLowWageDailyExemption: 176, professionalTaxEnabled: false, professionalTaxSlabs: [], medicalInsuranceEnabled: false, medicalInsuranceEmployerRate: 0 });
  const [taxSlabsJson, setTaxSlabsJson] = useState("[]");
  const [profileDraft, setProfileDraft] = useState<PayrollStatutoryProfile>({ employeeId: "", pfEnrolled: false, esiInsured: false, esiCoverageContinues: false, esiEmployeeExempt: false, medicalInsuranceAmount: 0 });
  const [holidays, setHolidays] = useState<HrHoliday[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [letters, setLetters] = useState<EmployeeLetter[]>([]);
  const [attendanceDate, setAttendanceDate] = useState(todayKey());
  const [payrollMonth, setPayrollMonth] = useState(currentMonth());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [holidayForm, setHolidayForm] = useState({ name: "", date: todayKey(), type: "PUBLIC", description: "", hotelId: "" });
  const [leaveForm, setLeaveForm] = useState({ employeeId: "", leaveType: "ANNUAL", startDate: todayKey(), endDate: todayKey(), reason: "" });
  const [letterForm, setLetterForm] = useState({ employeeId: "", type: "OFFER" as EmployeeLetterType, title: "", issueDate: todayKey(), content: "", isPublished: true });
  const [attendanceDrafts, setAttendanceDrafts] = useState<Record<string, AttendanceDraft>>({});
  const [paymentReference, setPaymentReference] = useState("");
  const [componentForm, setComponentForm] = useState({ employeeId: "", name: "", kind: "EARNING" as AdminPayrollComponent["kind"], calculation: "FIXED" as AdminPayrollComponent["calculation"], amount: "", effectiveFrom: todayKey(), isTaxable: true });

  const user = api.getUser();
  const isHrManager = ["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER", "HR", "HR_ADMIN"].includes(String(user?.role || "").toUpperCase());
  const canCreate = isHrManager || canPerform(user, "employees", "create");
  const canEdit = isHrManager || canPerform(user, "employees", "edit");
  const canDelete = isHrManager || canPerform(user, "employees", "delete");
  const hotelNames = useMemo(() => new Map(hotels.map((hotel) => [hotel.slug || hotel._id, hotel.name])), [hotels]);
  const employeeNames = useMemo(() => new Map(employees.map((employee) => [employee.id, employee.name])), [employees]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [employeeRows, hotelRows] = await Promise.all([
        api.getAdminEmployees(),
        api.getAdminHotels().catch(() => [] as AdminHotel[]),
      ]);
      setEmployees(employeeRows);
      setHotels(hotelRows);
      if (section === "payroll") {
        const [runs, components, settings, profiles] = await Promise.all([api.getHrPayrollRuns(payrollMonth), api.getHrPayrollComponents(), api.getPayrollStatutorySettings(statutoryHotelId || undefined), api.getPayrollStatutoryProfiles(statutoryHotelId || undefined)]);
        setPayrollRuns(runs);
        setPayroll(runs.flatMap((run) => run.records || []));
        setPayrollComponents(components);
        setStatutorySettings(settings);
        setTaxSlabsJson(JSON.stringify(settings.professionalTaxSlabs || [], null, 2));
        setStatutoryProfiles(profiles);
      }
      if (section === "holidays") setHolidays(await api.getHrHolidays());
      if (section === "leave") setLeaveRequests(await api.getHrLeaveRequests());
      if (section === "attendance") setAttendance(await api.getHrAttendance(attendanceDate));
      if (section === "letters") setLetters(await api.getHrEmployeeLetters());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load HR records.");
    } finally {
      setLoading(false);
    }
  }, [section, payrollMonth, attendanceDate, statutoryHotelId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (section !== "leave" && section !== "attendance") return;
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load, section]);

  useEffect(() => {
    if (section !== "attendance") return;
    const byEmployee = new Map(attendance.map((record) => [record.employeeId, record]));
    setAttendanceDrafts(Object.fromEntries(employees.map((employee) => {
      const record = byEmployee.get(employee.id);
      return [employee.id, {
        status: record?.status || "PRESENT",
        checkIn: timeInput(record?.checkInAt),
        checkOut: timeInput(record?.checkOutAt),
        notes: record?.notes || "",
      }];
    })));
  }, [section, attendance, employees]);

  async function runAction(key: string, action: () => Promise<unknown>, successMessage: string) {
    setBusy(key);
    setNotice("");
    setError("");
    try {
      await action();
      setNotice(successMessage);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The HR update failed.");
    } finally {
      setBusy("");
    }
  }

  async function submitHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return setError("You do not have permission to add holidays.");
    await runAction("holiday-create", async () => {
      await api.createHrHoliday({ ...holidayForm, hotelId: holidayForm.hotelId || undefined });
      setHolidayForm({ name: "", date: todayKey(), type: "PUBLIC", description: "", hotelId: "" });
    }, "Holiday added.");
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return setError("You do not have permission to create leave requests.");
    await runAction("leave-create", () => api.createHrLeaveRequest(leaveForm), "Leave request submitted.");
  }

  async function submitLetter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return setError("You do not have permission to issue employee letters.");
    await runAction("letter-create", async () => {
      await api.createHrEmployeeLetter(letterForm);
      setLetterForm({ ...letterForm, title: "", content: "" });
    }, "Employee letter issued.");
  }

  async function updateLetterVisibility(letter: EmployeeLetter) {
    if (!canEdit) return setError("You do not have permission to change letter visibility.");
    await runAction(
      letter.id,
      () => api.setHrEmployeeLetterPublished(letter.id, !letter.isPublished),
      letter.isPublished ? "Letter unpublished from employee self-service." : "Letter published to employee self-service.",
    );
  }

  async function generatePayroll() {
    if (!canCreate) return setError("You do not have permission to generate payroll.");
    await runAction("payroll-generate", () => api.generateHrPayrollRun(payrollMonth), `Payroll run generated for ${payrollMonth}.`);
  }

  async function transitionRun(run: AdminPayrollRun, status: PayrollRunStatus) {
    if (status === "PAID" && !paymentReference.trim()) return setError("Enter a payment reference before recording payment.");
    await runAction(`run-${run.id}`, () => api.transitionHrPayrollRun(run.id, status, status === "PAID" ? { paymentReference: paymentReference.trim() } : undefined), `Payroll run ${status.toLowerCase()}.`);
    if (status === "PAID") setPaymentReference("");
  }

  async function submitPayrollComponent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return setError("You do not have permission to manage pay components.");
    await runAction("component-create", () => api.createHrPayrollComponent({ ...componentForm, amount: Number(componentForm.amount), isRecurring: true }), "Recurring pay component added.");
    setComponentForm({ ...componentForm, name: "", amount: "" });
  }

  async function saveStatutorySettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return setError("You do not have permission to edit payroll statutory settings.");
    let slabs: PayrollStatutorySettings["professionalTaxSlabs"];
    try { slabs = JSON.parse(taxSlabsJson); if (!Array.isArray(slabs)) throw new Error(); }
    catch { return setError("Professional tax slabs must be valid JSON in the example array format."); }
    await runAction("statutory-settings", () => api.savePayrollStatutorySettings({ ...statutorySettings, professionalTaxSlabs: slabs }, statutoryHotelId || undefined), "Statutory payroll settings saved.");
  }

  function selectStatutoryEmployee(employeeId: string) {
    const profile = statutoryProfiles.find((row) => row.employeeId === employeeId);
    setProfileDraft(profile ? { ...profile } : { employeeId, pfEnrolled: false, esiInsured: false, esiCoverageContinues: false, esiEmployeeExempt: false, medicalInsuranceAmount: 0 });
  }

  async function saveStatutoryProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !profileDraft.employeeId) return setError("Select an employee and check your payroll edit permission.");
    const { employeeId, employee: _employee, id: _id, ...data } = profileDraft;
    await runAction(`stat-profile-${employeeId}`, () => api.savePayrollStatutoryProfile(employeeId, data), "Employee statutory profile saved.");
  }

  function exportPayrollRegister() {
    const earningNames = [...new Set(payroll.flatMap((row) => (row.earningsBreakdown || []).filter((item) => item.name !== "Base salary").map((item) => item.name)))];
    const deductionNames = [...new Set(payroll.flatMap((row) => (row.deductionsBreakdown || []).map((item) => item.name)))];
    const employerNames = [...new Set(payroll.flatMap((row) => (row.employerContributionsBreakdown || []).map((item) => item.name)))];
    const componentValue = (items: AdminPayrollRecord["earningsBreakdown"], name: string) => items?.find((item) => item.name === name)?.amount || 0;
    exportToExcel({ filename: `payroll-${payrollMonth}`, sheetName: "Payroll register", headers: ["Employee", "Employee code", "Hotel", "Month", "Base salary", ...earningNames.map((name) => `Earning: ${name}`), "Gross earnings", ...deductionNames.map((name) => `Deduction: ${name}`), "Total employee deductions", "Net pay", ...employerNames.map((name) => `Employer: ${name}`), "Employer cost", "Paid days", "Unpaid days", "Run status", "Payment reference"], rows: payroll.map((row) => {
      const run = payrollRuns.find((candidate) => candidate.id === row.payrollRunId);
      const employerContributions = row.employerContributionsBreakdown || [];
      const gross = row.earningsBreakdown?.reduce((sum, item) => sum + item.amount, 0) ?? row.baseSalary + row.allowances;
      const employerCost = run?.events.length ? gross + employerContributions.reduce((sum, item) => sum + item.amount, 0) : "Not captured for legacy run";
      return [row.employee?.name || "Employee", row.employee?.employeeCode, row.hotelId ? hotelNames.get(row.hotelId) || row.hotelId : "Portfolio", row.payrollMonth, row.baseSalary, ...earningNames.map((name) => componentValue(row.earningsBreakdown, name)), gross, ...deductionNames.map((name) => componentValue(row.deductionsBreakdown, name)), row.deductions, row.netSalary, ...employerNames.map((name) => componentValue(employerContributions, name)), employerCost, row.paidDays, row.unpaidDays, run?.status || row.status, run?.paymentReference || ""];
    }) });
  }

  function printPayslip(run: AdminPayrollRun, row: AdminPayrollRecord) {
    const escape = (value: unknown) => String(value ?? "").replace(/[&<>\"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!);
    const items = (value: AdminPayrollRecord["earningsBreakdown"]) => (value || []).map((item) => `<tr><td>${escape(item.name)}</td><td>${escape(money(item.amount))}</td></tr>`).join("") || "<tr><td colspan=2>None</td></tr>";
    const win = window.open("", "_blank", "width=800,height=900");
    if (!win) return setError("Allow pop-ups to print payslips.");
    const gross = row.earningsBreakdown?.reduce((sum, item) => sum + item.amount, 0) ?? row.baseSalary + row.allowances;
    const employerCost = run.events.length ? money(gross + (row.employerContributionsBreakdown || []).reduce((sum, item) => sum + item.amount, 0)) : "Not captured for legacy run";
    win.document.write(`<html><head><title>Payslip</title><style>body{font:14px Arial;padding:40px;max-width:760px;margin:auto;color:#234}table{width:100%;border-collapse:collapse;margin:20px 0}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}.total{text-align:right;font-size:20px;font-weight:bold}</style></head><body><h1>StayEase Payslip</h1><p>Period: ${escape(run.payrollMonth)} · ${escape(run.status)}</p><p>${escape(row.employee?.name)} (${escape(row.employee?.employeeCode)})</p><p>${row.paidDays} paid days of ${row.workingDays}; ${row.unpaidDays} unpaid days</p>${!run.events.length ? "<p>Legacy payroll record: statutory breakdown was not captured when this payroll was generated.</p>" : ""}<h2>Earnings</h2><table>${items(row.earningsBreakdown)}</table><h2>Employee deductions</h2><table>${items(row.deductionsBreakdown)}</table><h2>Employer contributions (informational)</h2><table>${items(row.employerContributionsBreakdown)}</table><p class="total">Gross earnings: ${escape(money(gross))}</p><p class="total">Net pay: ${escape(money(row.netSalary))}</p><p>Employer cost: ${escape(employerCost)}</p><p>Payment reference: ${escape(run.paymentReference || "Pending")}</p><button onclick="window.print()">Print / Save PDF</button></body></html>`);
    win.document.close();
  }

  const heading = titles[section];
  const stats = section === "payroll"
    ? [
        { label: "Payroll runs", value: payrollRuns.length },
        { label: "Awaiting review", value: payrollRuns.filter((run) => ["DRAFT", "SUBMITTED", "REJECTED"].includes(run.status)).length },
          { label: "Paid amount", value: money(payrollRuns.filter((run) => run.status === "PAID").reduce((sum, run) => sum + run.netTotal, 0)) },
      ]
    : section === "leave"
      ? [
          { label: "Requests", value: leaveRequests.length },
          { label: "Pending review", value: leaveRequests.filter((row) => row.status === "PENDING").length },
          { label: "Approved", value: leaveRequests.filter((row) => row.status === "APPROVED").length },
        ]
      : section === "attendance"
        ? [
            { label: "Employees", value: employees.length },
            { label: "Marked today", value: attendance.length },
            { label: "Absent", value: attendance.filter((row) => row.status === "ABSENT").length },
          ]
        : section === "letters"
          ? [
              { label: "Issued letters", value: letters.length },
              { label: "Published", value: letters.filter((letter) => letter.isPublished).length },
              { label: "Draft / hidden", value: letters.filter((letter) => !letter.isPublished).length },
            ]
        : [
            { label: "Upcoming holidays", value: holidays.filter((row) => row.date.slice(0, 10) >= todayKey()).length },
            { label: "Portfolio-wide", value: holidays.filter((row) => !row.hotelId).length },
            { label: "Properties", value: new Set(holidays.map((row) => row.hotelId).filter(Boolean)).size },
          ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="admin-eyebrow">HUMAN RESOURCES</div>
          <h1 className="mt-1 text-2xl font-semibold text-charcoal">{heading.title}</h1>
          <p className="mt-1 text-xs text-muted">{heading.description}</p>
        </div>
        <button type="button" className="admin-secondary-button" onClick={() => void load()} disabled={loading}>Refresh</button>
      </div>

      {notice && <div className="admin-inline-notice" role="status">{notice}</div>}
      {error && <div className="admin-inline-notice" role="alert">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((item) => <section key={item.label} className="admin-stat-card"><span>{item.label}</span><strong>{item.value}</strong></section>)}
      </div>

      {section === "payroll" && <>
        <section className="admin-panel admin-table-panel">
          <div className="admin-panel-heading flex flex-wrap items-end justify-between gap-3"><div><h2>Payroll runs</h2><p>Generate a salary snapshot, submit it for review, approve it, then record payment.</p><p className="mt-1">Configure statutory deductions using company-approved rates.</p></div><div className="flex flex-wrap items-end gap-2"><label className="text-xs">Payroll month<input className="admin-input mt-1 block" type="month" value={payrollMonth} onChange={(event) => setPayrollMonth(event.target.value)} /></label><button type="button" className="admin-primary-button" disabled={busy !== "" || !canCreate} onClick={() => void generatePayroll()}>Generate payroll</button><button type="button" className="admin-secondary-button" disabled={!payroll.length} onClick={exportPayrollRegister}>Export register</button></div></div>
          {payrollRuns.map((run) => <div key={run.id} className="border-b border-line"><div className="flex flex-wrap items-center justify-between gap-3 bg-mist px-4 py-3"><div><strong>{run.payrollMonth} payroll run</strong> <span className="admin-status-pill">{run.status}</span><p className="mt-1 text-xs text-muted">{run.employeeCount} employees · Gross {money(run.grossTotal)} · Employee deductions {money(run.deductionsTotal)} · Net {money(run.netTotal)} · Employer cost {run.events.length ? money(run.employerCostTotal) : "not captured for legacy run"}{run.paymentReference ? ` · Ref ${run.paymentReference}` : ""}</p></div><div className="flex flex-wrap items-center gap-2">{["DRAFT", "REJECTED"].includes(run.status) && <button className="admin-primary-button" disabled={!canEdit || !!busy} onClick={() => void transitionRun(run, "SUBMITTED")}>Submit for review</button>}{run.status === "SUBMITTED" && <><button className="admin-primary-button" disabled={!canEdit || !!busy} onClick={() => void transitionRun(run, "APPROVED")}>Approve</button><button className="admin-danger-button" disabled={!canEdit || !!busy} onClick={() => void transitionRun(run, "REJECTED")}>Reject</button></>}{run.status === "APPROVED" && <><input className="admin-input" aria-label="Payment reference" placeholder="Bank / payment reference" value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} /><button className="admin-primary-button" disabled={!canEdit || !!busy || !paymentReference.trim()} onClick={() => void transitionRun(run, "PAID")}>Record payment</button></>}</div></div>
            <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Hotel</th><th>Base</th><th>Earnings</th><th>Deductions</th><th>Employer contrib.</th><th>Net pay</th><th>Paid days</th><th>Payslip</th></tr></thead><tbody>{run.records.map((row) => <tr key={row.id}><td>{row.employee?.name || employeeNames.get(row.employeeId) || "Employee"}<small className="block text-muted">{row.employee?.employeeCode}</small></td><td>{row.hotelId ? hotelNames.get(row.hotelId) || row.hotelId : "Portfolio"}</td><td>{money(row.baseSalary)}</td><td>{money(row.allowances)}<small className="block text-muted">{row.earningsBreakdown?.map((item) => item.name).join(", ")}</small></td><td>{money(row.deductions)}<small className="block text-muted">{row.deductionsBreakdown?.map((item) => item.name).join(", ") || "None"}</small></td><td>{money((row.employerContributionsBreakdown || []).reduce((sum, item) => sum + item.amount, 0))}<small className="block text-muted">{row.employerContributionsBreakdown?.map((item) => item.name).join(", ") || "None"}</small></td><td className="font-semibold">{money(row.netSalary)}</td><td>{row.paidDays}/{row.workingDays}<small className="block text-muted">{row.unpaidDays} unpaid</small></td><td>{["APPROVED", "PAID"].includes(run.status) && <button className="admin-secondary-button" onClick={() => printPayslip(run, row)}>Print payslip</button>}</td></tr>)}</tbody></table></div>
            <details className="px-4 py-3 text-xs"><summary className="cursor-pointer">Audit history ({run.events.length})</summary>{run.events.map((event) => <p key={event.id}>{new Date(event.createdAt).toLocaleString()} · {event.fromStatus ? `${event.fromStatus} → ` : ""}{event.toStatus}{event.note ? ` · ${event.note}` : ""}</p>)}</details>
          </div>)}
          {!loading && payrollRuns.length === 0 && <p className="admin-empty">No payroll run for this month. Generate payroll to create a draft.</p>}
        </section>
        <section className="admin-panel p-4"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-semibold">Statutory and benefit rules</h2><p className="mt-1 text-xs text-muted">Settings apply to the selected property; default statutory rules stay off until your company confirms eligibility and jurisdiction.</p></div><label className="text-xs">Property<select className="admin-input mt-1 block" value={statutoryHotelId} onChange={(event) => setStatutoryHotelId(event.target.value)}><option value="">Portfolio / unassigned employees</option>{hotels.map((hotel) => <option key={hotel._id} value={hotel.slug || hotel._id}>{hotel.name}</option>)}</select></label></div>
          <form className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => void saveStatutorySettings(event)}>
            <label className="text-xs">State / jurisdiction<input className="admin-input mt-1 block w-full" placeholder="e.g. Karnataka" value={statutorySettings.jurisdiction || ""} onChange={(event) => setStatutorySettings({ ...statutorySettings, jurisdiction: event.target.value })} /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={statutorySettings.pfEnabled} onChange={(event) => setStatutorySettings({ ...statutorySettings, pfEnabled: event.target.checked })} /> Calculate Provident Fund</label>
            <label className="text-xs">PF employee rate (%)<input className="admin-input mt-1 block w-full" type="number" min="0" max="100" step="0.01" value={statutorySettings.pfEmployeeRate} onChange={(event) => setStatutorySettings({ ...statutorySettings, pfEmployeeRate: Number(event.target.value) })} /></label>
            <label className="text-xs">PF employer rate (%)<input className="admin-input mt-1 block w-full" type="number" min="0" max="100" step="0.01" value={statutorySettings.pfEmployerRate} onChange={(event) => setStatutorySettings({ ...statutorySettings, pfEmployerRate: Number(event.target.value) })} /></label>
            <label className="text-xs">PF wage ceiling (₹)<input className="admin-input mt-1 block w-full" type="number" min="0" step="1" value={statutorySettings.pfWageCeiling} onChange={(event) => setStatutorySettings({ ...statutorySettings, pfWageCeiling: Number(event.target.value) })} /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={statutorySettings.pfApplyAboveCeiling} onChange={(event) => setStatutorySettings({ ...statutorySettings, pfApplyAboveCeiling: event.target.checked })} /> PF on wages above ceiling</label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={statutorySettings.esiEnabled} onChange={(event) => setStatutorySettings({ ...statutorySettings, esiEnabled: event.target.checked })} /> Calculate ESI</label>
            <label className="text-xs">ESI employee rate (%)<input className="admin-input mt-1 block w-full" type="number" min="0" max="100" step="0.01" value={statutorySettings.esiEmployeeRate} onChange={(event) => setStatutorySettings({ ...statutorySettings, esiEmployeeRate: Number(event.target.value) })} /></label>
            <label className="text-xs">ESI employer rate (%)<input className="admin-input mt-1 block w-full" type="number" min="0" max="100" step="0.01" value={statutorySettings.esiEmployerRate} onChange={(event) => setStatutorySettings({ ...statutorySettings, esiEmployerRate: Number(event.target.value) })} /></label>
            <label className="text-xs">ESI wage ceiling (₹)<input className="admin-input mt-1 block w-full" type="number" min="0" step="1" value={statutorySettings.esiWageCeiling} onChange={(event) => setStatutorySettings({ ...statutorySettings, esiWageCeiling: Number(event.target.value) })} /></label>
            <label className="text-xs">ESI daily employee exemption (₹)<input className="admin-input mt-1 block w-full" type="number" min="0" step="1" value={statutorySettings.esiLowWageDailyExemption} onChange={(event) => setStatutorySettings({ ...statutorySettings, esiLowWageDailyExemption: Number(event.target.value) })} /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={statutorySettings.professionalTaxEnabled} onChange={(event) => setStatutorySettings({ ...statutorySettings, professionalTaxEnabled: event.target.checked })} /> Calculate professional tax</label>
            <label className="md:col-span-2 xl:col-span-4 text-xs">Professional tax slabs (JSON; February can have a separate amount)<textarea className="admin-input mt-1 block min-h-28 w-full font-mono" value={taxSlabsJson} onChange={(event) => setTaxSlabsJson(event.target.value)} /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={statutorySettings.medicalInsuranceEnabled} onChange={(event) => setStatutorySettings({ ...statutorySettings, medicalInsuranceEnabled: event.target.checked })} /> Deduct employee medical insurance plan</label>
            <label className="text-xs">Employer medical insurance rate (%)<input className="admin-input mt-1 block w-full" type="number" min="0" max="100" step="0.01" value={statutorySettings.medicalInsuranceEmployerRate} onChange={(event) => setStatutorySettings({ ...statutorySettings, medicalInsuranceEmployerRate: Number(event.target.value) })} /></label>
            <button className="admin-primary-button" disabled={!canEdit || !!busy}>Save statutory settings</button>
          </form>
          <p className="mt-2 text-xs text-muted">Slab format: [{'{'}"minSalary":0,"maxSalary":24999,"amount":0{'}'}, {'{'}"minSalary":25000,"maxSalary":null,"amount":200,"februaryAmount":300{'}'}]. Rates and applicability must be verified for each establishment before payroll is generated.</p>
          <form className="mt-6 grid gap-3 border-t border-line pt-4 md:grid-cols-3" onSubmit={(event) => void saveStatutoryProfile(event)}><div className="md:col-span-3"><h3 className="text-sm font-semibold">Employee enrollment and exemptions</h3><p className="mt-1 text-xs text-muted">Use the employee’s actual enrollment status and statutory identifiers.</p></div><select className="admin-input" value={profileDraft.employeeId} onChange={(event) => selectStatutoryEmployee(event.target.value)}><option value="">Select employee</option>{statutoryProfiles.map((row) => <option key={row.employeeId} value={row.employeeId}>{row.employee.name} · {row.employee.employeeCode}</option>)}</select><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={profileDraft.pfEnrolled} onChange={(event) => setProfileDraft({ ...profileDraft, pfEnrolled: event.target.checked })} /> Employee is a PF member</label><input className="admin-input" placeholder="UAN / PF number" value={profileDraft.providentFundNumber || ""} onChange={(event) => setProfileDraft({ ...profileDraft, providentFundNumber: event.target.value })} /><input className="admin-input" type="number" min="0" placeholder="PF wage override (optional)" value={profileDraft.pfWageOverride ?? ""} onChange={(event) => setProfileDraft({ ...profileDraft, pfWageOverride: event.target.value === "" ? null : Number(event.target.value) })} /><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={profileDraft.esiInsured} onChange={(event) => setProfileDraft({ ...profileDraft, esiInsured: event.target.checked })} /> Employee is ESI insured</label><input className="admin-input" placeholder="ESI insurance number" value={profileDraft.esiInsuranceNumber || ""} onChange={(event) => setProfileDraft({ ...profileDraft, esiInsuranceNumber: event.target.value })} /><input className="admin-input" type="number" min="0" placeholder="ESI wage override (optional)" value={profileDraft.esiWageOverride ?? ""} onChange={(event) => setProfileDraft({ ...profileDraft, esiWageOverride: event.target.value === "" ? null : Number(event.target.value) })} /><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={profileDraft.esiCoverageContinues} onChange={(event) => setProfileDraft({ ...profileDraft, esiCoverageContinues: event.target.checked })} /> ESI coverage continues this contribution period</label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={profileDraft.esiEmployeeExempt} onChange={(event) => setProfileDraft({ ...profileDraft, esiEmployeeExempt: event.target.checked })} /> Exempt employee ESI share</label><input className="admin-input" type="number" min="0" step="0.01" placeholder="Monthly employee medical premium" value={profileDraft.medicalInsuranceAmount} onChange={(event) => setProfileDraft({ ...profileDraft, medicalInsuranceAmount: Number(event.target.value) })} /><button className="admin-primary-button" disabled={!canEdit || !profileDraft.employeeId || !!busy}>Save employee profile</button></form>
        </section>
        <section className="admin-panel p-4"><h2 className="text-sm font-semibold">Recurring salary components</h2><p className="mt-1 text-xs text-muted">Add recurring employee earnings or deductions. Percentages use base salary.</p><form className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-6" onSubmit={(event) => void submitPayrollComponent(event)}><select required className="admin-input xl:col-span-2" value={componentForm.employeeId} onChange={(event) => setComponentForm({ ...componentForm, employeeId: event.target.value })}><option value="">Select employee</option>{employees.filter((employee) => employee.isActive).map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employeeCode}</option>)}</select><input required className="admin-input" placeholder="Component name" value={componentForm.name} onChange={(event) => setComponentForm({ ...componentForm, name: event.target.value })} /><select className="admin-input" value={componentForm.kind} onChange={(event) => setComponentForm({ ...componentForm, kind: event.target.value as AdminPayrollComponent["kind"] })}><option value="EARNING">Earning</option><option value="DEDUCTION">Deduction</option></select><select className="admin-input" value={componentForm.calculation} onChange={(event) => setComponentForm({ ...componentForm, calculation: event.target.value as AdminPayrollComponent["calculation"] })}><option value="FIXED">Fixed amount</option><option value="PERCENTAGE">Percentage</option></select><input required min="0" step="0.01" type="number" className="admin-input" placeholder="Amount" value={componentForm.amount} onChange={(event) => setComponentForm({ ...componentForm, amount: event.target.value })} /><input required type="date" className="admin-input" aria-label="Effective from" value={componentForm.effectiveFrom} onChange={(event) => setComponentForm({ ...componentForm, effectiveFrom: event.target.value })} /><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={componentForm.isTaxable} onChange={(event) => setComponentForm({ ...componentForm, isTaxable: event.target.checked })} /> Taxable</label><button className="admin-primary-button" disabled={!canCreate || !!busy}>Add component</button></form>
          <div className="mt-4 overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Component</th><th>Kind</th><th>Calculation</th><th>Amount</th><th>Effective from</th><th /></tr></thead><tbody>{payrollComponents.map((component) => <tr key={component.id}><td>{component.employee?.name || employeeNames.get(component.employeeId) || "Employee"}</td><td>{component.name}</td><td>{component.kind}</td><td>{component.calculation}</td><td>{component.calculation === "FIXED" ? money(component.amount) : `${component.amount}%`}</td><td>{dateLabel(component.effectiveFrom)}</td><td><button className="admin-danger-button" disabled={!canDelete || !!busy} onClick={() => void runAction(component.id, () => api.deleteHrPayrollComponent(component.id), "Component deactivated.")}>Deactivate</button></td></tr>)}{!loading && !payrollComponents.length && <tr><td colSpan={7} className="admin-empty">No recurring components configured.</td></tr>}</tbody></table></div>
        </section>
      </>}

      {section === "holidays" && <>
        <section className="admin-panel p-4">
          <h2 className="text-sm font-semibold">Add a holiday</h2>
          <form className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={submitHoliday}>
            <input className="admin-input" required placeholder="Holiday name" value={holidayForm.name} onChange={(event) => setHolidayForm({ ...holidayForm, name: event.target.value })} />
            <input className="admin-input" required type="date" value={holidayForm.date} onChange={(event) => setHolidayForm({ ...holidayForm, date: event.target.value })} />
            <select className="admin-input" value={holidayForm.type} onChange={(event) => setHolidayForm({ ...holidayForm, type: event.target.value })}><option value="PUBLIC">Public</option><option value="PROPERTY">Property</option><option value="OPTIONAL">Optional</option></select>
            <select className="admin-input" value={holidayForm.hotelId} onChange={(event) => setHolidayForm({ ...holidayForm, hotelId: event.target.value })}><option value="">All properties</option>{hotels.map((hotel) => <option key={hotel._id} value={hotel.slug || hotel._id}>{hotel.name}</option>)}</select>
            <button className="admin-primary-button" disabled={busy !== "" || !canCreate}>{busy === "holiday-create" ? "Saving…" : "Add holiday"}</button>
            <input className="admin-input sm:col-span-2 xl:col-span-5" placeholder="Description (optional)" value={holidayForm.description} onChange={(event) => setHolidayForm({ ...holidayForm, description: event.target.value })} />
          </form>
        </section>
        <section className="admin-panel admin-table-panel"><div className="admin-panel-heading"><div><h2>Holiday calendar</h2><p>{holidays.length} active holidays</p></div></div>
          <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Date</th><th>Holiday</th><th>Type</th><th>Applies to</th><th>Description</th><th /></tr></thead><tbody>
            {holidays.map((row) => <tr key={row.id}><td>{dateLabel(row.date)}</td><td className="font-medium">{row.name}</td><td>{row.type}</td><td>{row.hotelId ? hotelNames.get(row.hotelId) || row.hotelId : "All properties"}</td><td>{row.description || "—"}</td><td><button type="button" className="admin-danger-button" disabled={!canDelete || busy === row.id} onClick={() => void runAction(row.id, () => api.deleteHrHoliday(row.id), "Holiday removed.")}>Remove</button></td></tr>)}
            {!loading && holidays.length === 0 && <tr><td colSpan={6} className="admin-empty">No holidays have been added.</td></tr>}
          </tbody></table></div>
        </section>
      </>}

      {section === "leave" && <>
        <section className="admin-panel p-4"><h2 className="text-sm font-semibold">Create leave request</h2>
          <form className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-6" onSubmit={submitLeave}>
            <select className="admin-input xl:col-span-2" required value={leaveForm.employeeId} onChange={(event) => setLeaveForm({ ...leaveForm, employeeId: event.target.value })}><option value="">Select employee</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employeeCode}</option>)}</select>
            <select className="admin-input" value={leaveForm.leaveType} onChange={(event) => setLeaveForm({ ...leaveForm, leaveType: event.target.value })}><option value="ANNUAL">Annual</option><option value="SICK">Sick</option><option value="CASUAL">Casual</option><option value="UNPAID">Unpaid</option><option value="OTHER">Other</option></select>
            <input className="admin-input" type="date" required value={leaveForm.startDate} onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })} />
            <input className="admin-input" type="date" required value={leaveForm.endDate} onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })} />
            <button className="admin-primary-button" disabled={busy !== "" || !canCreate}>{busy === "leave-create" ? "Submitting…" : "Submit request"}</button>
            <input className="admin-input sm:col-span-2 xl:col-span-6" placeholder="Reason (optional)" value={leaveForm.reason} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} />
          </form>
        </section>
        <section className="admin-panel admin-table-panel"><div className="admin-panel-heading"><div><h2>Leave requests</h2><p>Review requests and record a decision.</p></div></div>
          <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead><tbody>
            {leaveRequests.map((row) => <tr key={row.id}><td>{row.employee?.name || employeeNames.get(row.employeeId) || "Employee"}</td><td>{row.leaveType}</td><td>{dateLabel(row.startDate)} – {dateLabel(row.endDate)}</td><td>{row.days}</td><td>{row.reason || "—"}</td><td>{row.status}</td><td>{row.status === "PENDING" && <div className="flex gap-2"><button type="button" className="admin-primary-button" disabled={!canEdit || busy === row.id} onClick={() => void runAction(row.id, () => api.updateHrLeaveRequest(row.id, "APPROVED"), "Leave request approved.")}>Approve</button><button type="button" className="admin-danger-button" disabled={!canEdit || busy === row.id} onClick={() => void runAction(row.id, () => api.updateHrLeaveRequest(row.id, "REJECTED"), "Leave request rejected.")}>Reject</button></div>}</td></tr>)}
            {!loading && leaveRequests.length === 0 && <tr><td colSpan={7} className="admin-empty">No leave requests found.</td></tr>}
          </tbody></table></div>
        </section>
      </>}

      {section === "attendance" && <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading flex flex-wrap items-end justify-between gap-3"><div><h2>Daily attendance</h2><p>Mark status and working hours for each active employee.</p></div><label className="text-xs">Attendance date<input className="admin-input mt-1 block" type="date" value={attendanceDate} onChange={(event) => setAttendanceDate(event.target.value)} /></label></div>
        <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Hotel</th><th>Status</th><th>Check in</th><th>Check out</th><th>Notes</th><th /></tr></thead><tbody>
          {employees.filter((employee) => employee.isActive).map((employee) => {
            const draft = attendanceDrafts[employee.id] || { status: "PRESENT" as const, checkIn: "", checkOut: "", notes: "" };
            const saved = attendance.some((record) => record.employeeId === employee.id);
            return <tr key={employee.id}><td>{employee.name}<small className="block text-muted">{employee.employeeCode}</small></td><td>{employee.hotelId ? hotelNames.get(employee.hotelId) || employee.hotelId : "—"}</td><td><select className="admin-input" value={draft.status} onChange={(event) => setAttendanceDrafts({ ...attendanceDrafts, [employee.id]: { ...draft, status: event.target.value as AttendanceRecord["status"] } })}><option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="LATE">Late</option><option value="REMOTE">Remote</option><option value="ON_LEAVE">On leave</option></select></td><td><input className="admin-input" type="time" value={draft.checkIn} onChange={(event) => setAttendanceDrafts({ ...attendanceDrafts, [employee.id]: { ...draft, checkIn: event.target.value } })} /></td><td><input className="admin-input" type="time" value={draft.checkOut} onChange={(event) => setAttendanceDrafts({ ...attendanceDrafts, [employee.id]: { ...draft, checkOut: event.target.value } })} /></td><td><input className="admin-input" value={draft.notes} onChange={(event) => setAttendanceDrafts({ ...attendanceDrafts, [employee.id]: { ...draft, notes: event.target.value } })} placeholder="Optional" /></td><td><button type="button" className="admin-primary-button" disabled={!canEdit || busy === employee.id} onClick={() => void runAction(employee.id, () => api.saveHrAttendance({ employeeId: employee.id, date: attendanceDate, status: draft.status, checkInAt: recordTime(attendanceDate, draft.checkIn), checkOutAt: recordTime(attendanceDate, draft.checkOut), notes: draft.notes }), saved ? "Attendance updated." : "Attendance recorded.")}>{busy === employee.id ? "Saving…" : "Save"}</button></td></tr>;
          })}
          {!loading && employees.filter((employee) => employee.isActive).length === 0 && <tr><td colSpan={7} className="admin-empty">No active employees found.</td></tr>}
        </tbody></table></div>
      </section>}

      {section === "letters" && <>
        <section className="admin-panel p-4">
          <h2 className="text-sm font-semibold">Issue an employee letter</h2>
          <p className="mt-1 text-xs text-muted">Published letters appear in the employee’s self-service menu, where they can print or save them as PDF.</p>
          <form className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => void submitLetter(event)}>
            <select className="admin-input xl:col-span-2" required value={letterForm.employeeId} onChange={(event) => setLetterForm({ ...letterForm, employeeId: event.target.value })}>
              <option value="">Select employee</option>
              {employees.filter((employee) => employee.isActive).map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.employeeCode || employee.email}</option>)}
            </select>
            <select className="admin-input" value={letterForm.type} onChange={(event) => setLetterForm({ ...letterForm, type: event.target.value as EmployeeLetterType })}>
              <option value="OFFER">Offer letter</option><option value="APPOINTMENT">Appointment letter</option><option value="RELIEVING">Relieving letter</option><option value="EXPERIENCE">Experience letter</option><option value="PROMOTION">Promotion letter</option><option value="OTHER">Other</option>
            </select>
            <input className="admin-input" type="date" required aria-label="Issue date" value={letterForm.issueDate} onChange={(event) => setLetterForm({ ...letterForm, issueDate: event.target.value })} />
            <input className="admin-input sm:col-span-2 xl:col-span-4" required maxLength={160} placeholder="Letter title" value={letterForm.title} onChange={(event) => setLetterForm({ ...letterForm, title: event.target.value })} />
            <textarea className="admin-input min-h-40 sm:col-span-2 xl:col-span-4" required maxLength={30000} placeholder="Write the official letter content…" value={letterForm.content} onChange={(event) => setLetterForm({ ...letterForm, content: event.target.value })} />
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={letterForm.isPublished} onChange={(event) => setLetterForm({ ...letterForm, isPublished: event.target.checked })} /> Publish to employee now</label>
            <button className="admin-primary-button" disabled={!canCreate || !!busy}>{busy === "letter-create" ? "Issuing…" : "Issue letter"}</button>
          </form>
        </section>
        <section className="admin-panel admin-table-panel">
          <div className="admin-panel-heading"><div><h2>Issued letters</h2><p>Manage which letters are visible in each employee’s self-service account.</p></div></div>
          <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Type</th><th>Title</th><th>Issue date</th><th>Visibility</th><th /></tr></thead><tbody>
            {letters.map((letter) => <tr key={letter.id}>
              <td>{letter.employee?.name || employeeNames.get(letter.employeeId) || "Employee"}<small className="block text-muted">{letter.employee?.employeeCode}</small></td>
              <td>{letter.type}</td><td>{letter.title}</td><td>{dateLabel(letter.issueDate)}</td>
              <td>{letter.isPublished ? "Published" : "Hidden"}</td>
              <td><button type="button" className={letter.isPublished ? "admin-danger-button" : "admin-secondary-button"} disabled={!canEdit || !!busy} onClick={() => void updateLetterVisibility(letter)}>{letter.isPublished ? "Unpublish" : "Publish"}</button></td>
            </tr>)}
            {!loading && letters.length === 0 && <tr><td colSpan={6} className="admin-empty">No employee letters have been issued.</td></tr>}
          </tbody></table></div>
        </section>
      </>}
    </div>
  );
}
