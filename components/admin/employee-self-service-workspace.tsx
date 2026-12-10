"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  api,
  type AttendanceRecord,
  type EmployeeLetter,
  type EmployeePayslip,
  type LeaveRequest,
} from "@/lib/api-client";
import type { AdminSection } from "./admin-data";

type EmployeeSection = Extract<AdminSection, "my-attendance" | "my-leave" | "my-letters" | "my-payslips">;

const headings: Record<EmployeeSection, { title: string; description: string }> = {
  "my-attendance": { title: "My attendance", description: "Record today’s check-in and check-out, and review your attendance history." },
  "my-leave": { title: "My leave requests", description: "Apply for leave and follow its approval status." },
  "my-letters": { title: "My letters", description: "View and print letters released to you by Human Resources." },
  "my-payslips": { title: "My payslips", description: "Your payslips are available here after payroll has been paid." },
};

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function currentMonth() {
  return todayKey().slice(0, 7);
}

function dateLabel(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function timeLabel(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";
}

function money(value: number) {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[char]!);
}

function printLetter(letter: EmployeeLetter) {
  const printWindow = window.open("", "_blank", "width=800,height=900");
  if (!printWindow) throw new Error("Allow pop-ups to print or save your letter.");
  printWindow.document.write(
    `<html><head><title>${escapeHtml(letter.title)}</title><style>body{font:15px Arial,sans-serif;line-height:1.6;padding:48px;max-width:760px;margin:auto;color:#203b32}h1{font-size:24px}pre{font:inherit;white-space:pre-wrap}</style></head><body><p>StayEase · Human Resources</p><h1>${escapeHtml(letter.title)}</h1><p>${escapeHtml(letter.type)} · Issued ${escapeHtml(dateLabel(letter.issueDate))}</p><hr><pre>${escapeHtml(letter.content)}</pre><button onclick="window.print()">Print / Save PDF</button></body></html>`,
  );
  printWindow.document.close();
}

function printPayslip(record: EmployeePayslip) {
  const printWindow = window.open("", "_blank", "width=800,height=900");
  if (!printWindow) throw new Error("Allow pop-ups to print or save your payslip.");
  const rows = (items: EmployeePayslip["earningsBreakdown"]) =>
    (items || []).map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(money(item.amount))}</td></tr>`).join("") ||
    "<tr><td colspan='2'>None</td></tr>";
  const gross = record.earningsBreakdown?.reduce((sum, item) => sum + item.amount, 0) ?? record.baseSalary + record.allowances;
  printWindow.document.write(
    `<html><head><title>Payslip ${escapeHtml(record.payrollMonth)}</title><style>body{font:14px Arial,sans-serif;padding:40px;max-width:760px;margin:auto;color:#203b32}table{width:100%;border-collapse:collapse;margin:16px 0}td{padding:9px;border-bottom:1px solid #ddd}.total{font-size:19px;font-weight:bold;text-align:right}</style></head><body><h1>StayEase Payslip</h1><p>${escapeHtml(record.employee?.name)} · ${escapeHtml(record.employee?.employeeCode || record.employee?.email)}</p><p>Pay period: ${escapeHtml(record.payrollMonth)}</p><p>Paid on: ${escapeHtml(record.paidAt ? new Date(record.paidAt).toLocaleDateString("en-IN") : "—")}</p><h2>Earnings</h2><table>${rows(record.earningsBreakdown)}</table><h2>Deductions</h2><table>${rows(record.deductionsBreakdown)}</table><p>Paid days: ${record.paidDays} / ${record.workingDays}</p><p class='total'>Gross earnings: ${escapeHtml(money(gross))}</p><p class='total'>Net pay: ${escapeHtml(money(record.netSalary))}</p><button onclick="window.print()">Print / Save PDF</button></body></html>`,
  );
  printWindow.document.close();
}

export function EmployeeSelfServiceWorkspace({ section }: { section: EmployeeSection }) {
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [letters, setLetters] = useState<EmployeeLetter[]>([]);
  const [payslips, setPayslips] = useState<EmployeePayslip[]>([]);
  const [month, setMonth] = useState(currentMonth());
  const [leaveForm, setLeaveForm] = useState({ leaveType: "ANNUAL", startDate: todayKey(), endDate: todayKey(), reason: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const heading = headings[section];

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (section === "my-attendance") setAttendance(await api.getMyAttendance(month));
      if (section === "my-leave") setLeaveRequests(await api.getMyLeaveRequests());
      if (section === "my-letters") setLetters(await api.getMyLetters());
      if (section === "my-payslips") setPayslips(await api.getMyPayslips());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your employee records.");
    } finally {
      setLoading(false);
    }
  }, [month, section]);

  useEffect(() => { void load(); }, [load]);

  async function runAction(action: () => Promise<unknown>, successMessage: string): Promise<boolean> {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
      setNotice(successMessage);
      await load();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The employee request failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (leaveForm.endDate < leaveForm.startDate) {
      setError("The end date must be on or after the start date.");
      return;
    }
    const submitted = await runAction(
      () => api.createMyLeaveRequest(leaveForm),
      "Your leave request was sent to Human Resources.",
    );
    if (submitted) setLeaveForm({ ...leaveForm, reason: "" });
  }

  function runPrint(action: () => void) {
    setError("");
    try {
      action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the print view.");
    }
  }

  const canMarkToday = month === currentMonth();
  const todayAttendance = canMarkToday ? attendance.find((record) => record.date.slice(0, 10) === todayKey()) : undefined;
  const nextAttendanceAction = !canMarkToday
    ? null
    : !todayAttendance?.checkInAt
    ? "CHECK_IN"
    : !todayAttendance.checkOutAt
      ? "CHECK_OUT"
      : null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="admin-eyebrow">EMPLOYEE SELF SERVICE</div>
          <h1 className="mt-1 text-2xl font-semibold text-charcoal">{heading.title}</h1>
          <p className="mt-1 text-xs text-muted">{heading.description}</p>
        </div>
        <button type="button" className="admin-secondary-button" onClick={() => void load()} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {notice && <div className="admin-inline-notice" role="status">{notice}</div>}
      {error && <div className="admin-inline-notice" role="alert">{error}</div>}

      {section === "my-attendance" && <>
        <section className="admin-panel flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h2 className="text-sm font-semibold">Today · {dateLabel(todayKey())}</h2>
            <p className="mt-1 text-xs text-muted">
              {todayAttendance?.checkInAt
                ? `Checked in at ${timeLabel(todayAttendance.checkInAt)}${todayAttendance.checkOutAt ? ` · Checked out at ${timeLabel(todayAttendance.checkOutAt)}` : ""}`
                : "Check in when you begin your workday."}
            </p>
          </div>
          {nextAttendanceAction ? (
            <button
              type="button"
              className="admin-primary-button"
              disabled={busy || loading}
              onClick={() => void runAction(
                () => api.markMyAttendance(nextAttendanceAction),
                nextAttendanceAction === "CHECK_IN" ? "Your check-in was recorded." : "Your check-out was recorded.",
              )}
            >
              {busy ? "Saving…" : nextAttendanceAction === "CHECK_IN" ? "Check in" : "Check out"}
            </button>
          ) : <span className="admin-status-pill">{canMarkToday ? "Day complete" : "Select the current month to mark attendance"}</span>}
        </section>
        <section className="admin-panel admin-table-panel">
          <div className="admin-panel-heading flex flex-wrap items-end justify-between gap-3">
            <div><h2>Attendance history</h2><p>Only your own attendance records are shown.</p></div>
            <label className="text-xs">Month<input className="admin-input mt-1 block" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
          </div>
          <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Date</th><th>Status</th><th>Check in</th><th>Check out</th></tr></thead><tbody>
            {attendance.map((record) => <tr key={record.id}><td>{dateLabel(record.date)}</td><td>{record.status.replaceAll("_", " ")}</td><td>{timeLabel(record.checkInAt)}</td><td>{timeLabel(record.checkOutAt)}</td></tr>)}
            {!loading && attendance.length === 0 && <tr><td colSpan={4} className="admin-empty">No attendance records for this month.</td></tr>}
          </tbody></table></div>
        </section>
      </>}

      {section === "my-leave" && <>
        <section className="admin-panel p-4">
          <h2 className="text-sm font-semibold">Request leave</h2>
          <p className="mt-1 text-xs text-muted">Your request is routed to the HR leave management queue.</p>
          <form className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={submitLeave}>
            <select className="admin-input" value={leaveForm.leaveType} onChange={(event) => setLeaveForm({ ...leaveForm, leaveType: event.target.value })}>
              <option value="ANNUAL">Annual</option><option value="SICK">Sick</option><option value="CASUAL">Casual</option><option value="UNPAID">Unpaid</option><option value="OTHER">Other</option>
            </select>
            <label className="text-xs">From<input className="admin-input mt-1 block w-full" type="date" required min={todayKey()} value={leaveForm.startDate} onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })} /></label>
            <label className="text-xs">To<input className="admin-input mt-1 block w-full" type="date" required min={leaveForm.startDate} value={leaveForm.endDate} onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })} /></label>
            <input className="admin-input xl:col-span-2" placeholder="Reason (optional)" value={leaveForm.reason} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} />
            <button className="admin-primary-button sm:col-span-2 xl:col-span-5" disabled={busy}>Submit leave request</button>
          </form>
        </section>
        <section className="admin-panel admin-table-panel">
          <div className="admin-panel-heading"><div><h2>My requests</h2><p>Approval decisions made by HR appear here.</p></div></div>
          <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th></tr></thead><tbody>
            {leaveRequests.map((request) => <tr key={request.id}><td>{request.leaveType}</td><td>{dateLabel(request.startDate)} – {dateLabel(request.endDate)}</td><td>{request.days}</td><td>{request.reason || "—"}</td><td><span className="admin-status-pill">{request.status}</span></td></tr>)}
            {!loading && leaveRequests.length === 0 && <tr><td colSpan={5} className="admin-empty">You have not submitted any leave requests.</td></tr>}
          </tbody></table></div>
        </section>
      </>}

      {section === "my-letters" && <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading"><div><h2>Letters from Human Resources</h2><p>Published offer, appointment, relieving, experience, and other letters.</p></div></div>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {letters.map((letter) => <article key={letter.id} className="rounded border border-line p-4">
            <div className="flex items-start justify-between gap-3"><div><span className="admin-status-pill">{letter.type}</span><h3 className="mt-2 text-sm font-semibold">{letter.title}</h3><p className="mt-1 text-xs text-muted">Issued {dateLabel(letter.issueDate)}</p></div><button type="button" className="admin-secondary-button" onClick={() => runPrint(() => printLetter(letter))}>Print / Save PDF</button></div>
            <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-xs text-muted">{letter.content}</p>
          </article>)}
          {!loading && letters.length === 0 && <p className="admin-empty sm:col-span-2">No letters have been published to your account yet.</p>}
        </div>
      </section>}

      {section === "my-payslips" && <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading"><div><h2>Paid payroll statements</h2><p>Only completed and paid payrolls are available as payslips.</p></div></div>
        <div className="overflow-x-auto"><table className="admin-table"><thead><tr><th>Pay period</th><th>Paid days</th><th>Gross earnings</th><th>Deductions</th><th>Net pay</th><th /></tr></thead><tbody>
          {payslips.map((payslip) => {
            const gross = payslip.earningsBreakdown?.reduce((sum, item) => sum + item.amount, 0) ?? payslip.baseSalary + payslip.allowances;
            return <tr key={payslip.id}><td>{payslip.payrollMonth}</td><td>{payslip.paidDays} / {payslip.workingDays}</td><td>{money(gross)}</td><td>{money(payslip.deductions)}</td><td className="font-semibold">{money(payslip.netSalary)}</td><td><button type="button" className="admin-secondary-button" onClick={() => runPrint(() => printPayslip(payslip))}>Print / Save PDF</button></td></tr>;
          })}
          {!loading && payslips.length === 0 && <tr><td colSpan={6} className="admin-empty">Payslips will appear after HR marks a payroll run as paid.</td></tr>}
        </tbody></table></div>
      </section>}
    </div>
  );
}
