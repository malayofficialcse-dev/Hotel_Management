"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, type AdminEmployee, type AdminHotel, type AdminPayrollRecord, type AttendanceRecord, type HrHoliday, type LeaveRequest } from "@/lib/api-client";
import { canPerform, getEffectivePermissions } from "@/lib/rbac";
import type { AdminSection } from "./admin-data";

type HrSection = Extract<AdminSection, "payroll" | "holidays" | "leave" | "attendance">;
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
};

export function HrWorkspace({ section }: { section: HrSection }) {
  const [employees, setEmployees] = useState<AdminEmployee[]>([]);
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [payroll, setPayroll] = useState<AdminPayrollRecord[]>([]);
  const [holidays, setHolidays] = useState<HrHoliday[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceDate, setAttendanceDate] = useState(todayKey());
  const [payrollMonth, setPayrollMonth] = useState(currentMonth());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [holidayForm, setHolidayForm] = useState({ name: "", date: todayKey(), type: "PUBLIC", description: "", hotelId: "" });
  const [leaveForm, setLeaveForm] = useState({ employeeId: "", leaveType: "ANNUAL", startDate: todayKey(), endDate: todayKey(), reason: "" });
  const [attendanceDrafts, setAttendanceDrafts] = useState<Record<string, AttendanceDraft>>({});

  const user = api.getUser();
  const canCreate = canPerform(user, "employees", "create");
  const canEdit = canPerform(user, "employees", "edit");
  const canDelete = canPerform(user, "employees", "delete");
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
      if (section === "payroll") setPayroll(await api.getHrPayroll(payrollMonth));
      if (section === "holidays") setHolidays(await api.getHrHolidays());
      if (section === "leave") setLeaveRequests(await api.getHrLeaveRequests());
      if (section === "attendance") setAttendance(await api.getHrAttendance(attendanceDate));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load HR records.");
    } finally {
      setLoading(false);
    }
  }, [section, payrollMonth, attendanceDate]);

  useEffect(() => { void load(); }, [load]);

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

  async function generatePayroll() {
    if (!canCreate) return setError("You do not have permission to generate payroll.");
    await runAction("payroll-generate", () => api.generateHrPayroll(payrollMonth), `Payroll generated for ${payrollMonth}.`);
  }

  const heading = titles[section];
  const stats = section === "payroll"
    ? [
        { label: "Payroll records", value: payroll.length },
        { label: "Draft amount", value: money(payroll.filter((row) => row.status === "DRAFT").reduce((sum, row) => sum + row.netSalary, 0)) },
        { label: "Paid amount", value: money(payroll.filter((row) => row.status === "PAID").reduce((sum, row) => sum + row.netSalary, 0)) },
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

      {section === "payroll" && <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading flex flex-wrap items-end justify-between gap-3">
          <div><h2>Monthly payroll</h2><p>Payroll is generated from active employee salary records.</p></div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">Payroll month<input className="admin-input mt-1 block" type="month" value={payrollMonth} onChange={(event) => setPayrollMonth(event.target.value)} /></label>
            <button type="button" className="admin-primary-button" disabled={busy !== "" || !canCreate} onClick={() => void generatePayroll()}>{busy === "payroll-generate" ? "Generating…" : "Generate payroll"}</button>
          </div>
        </div>
        <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Employee</th><th>Hotel</th><th>Base salary</th><th>Allowances</th><th>Deductions</th><th>Net pay</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {payroll.map((row) => <tr key={row.id}><td>{row.employee?.name || employeeNames.get(row.employeeId) || "Employee"}<small className="block text-muted">{row.employee?.employeeCode}</small></td><td>{row.hotelId ? hotelNames.get(row.hotelId) || row.hotelId : "Portfolio"}</td><td>{money(row.baseSalary)}</td><td>{money(row.allowances)}</td><td>{money(row.deductions)}</td><td className="font-semibold">{money(row.netSalary)}</td><td><span className={`admin-status-pill ${row.status === "PAID" ? "is-active" : "is-pending"}`}>{row.status}</span></td><td>{row.status === "DRAFT" && <button type="button" className="admin-secondary-button" disabled={!canEdit || busy === row.id} onClick={() => void runAction(row.id, () => api.updateHrPayrollStatus(row.id, "PAID"), "Payroll marked as paid.")}>Mark paid</button>}</td></tr>)}
          {!loading && payroll.length === 0 && <tr><td colSpan={8} className="admin-empty">No payroll records for this month. Generate payroll to create drafts.</td></tr>}
        </tbody></table></div>
      </section>}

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
    </div>
  );
}
