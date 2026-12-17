"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Surface } from "@/components/ui";
import { api, type RestaurantOrderPaymentRecord } from "@/lib/api-client";

const PAYMENT_STATUSES = ["SUCCESS", "PENDING", "FAILED", "CANCELLED"];

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function formatMoney(value: number, currency: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  try {
    return amount.toLocaleString("en-IN", { style: "currency", currency });
  } catch {
    return `${currency} ${amount.toLocaleString("en-IN")}`;
  }
}

function statusClass(status: string) {
  const normalized = status.toUpperCase();
  return normalized === "SUCCESS" ? "bg-mint text-forest"
    : ["FAILED", "CANCELLED"].includes(normalized) ? "bg-blush text-red-800"
      : "bg-amber-50 text-amber-800";
}

export function RestaurantOrderPaymentsWorkspace() {
  const [payments, setPayments] = useState<RestaurantOrderPaymentRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const rows = await api.getAdminRestaurantOrderPayments();
        if (!active) return;
        setPayments(rows);
        setError("");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant order payments.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    setLoading(true);
    void refresh();
    const interval = window.setInterval(() => void refresh(), 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [refreshVersion]);

  const filteredPayments = useMemo(() => {
    const query = search.trim().toLowerCase();
    return payments.filter((payment) => {
      if (statusFilter !== "ALL" && payment.status.toUpperCase() !== statusFilter) return false;
      if (!query) return true;
      return [
        payment.id,
        payment.bookingCode,
        payment.metadata?.billNumber,
        payment.metadata?.transactionId,
        payment.guestName,
        payment.guestPhone,
        payment.guestEmail,
        payment.restaurantName,
        payment.hotelName,
        payment.tableNumber,
        payment.reservationCode,
      ].some((value) => String(value || "").toLowerCase().includes(query));
    });
  }, [payments, search, statusFilter]);

  const analytics = useMemo(() => {
    const successful = payments.filter((payment) => payment.status.toUpperCase() === "SUCCESS");
    const pendingCount = payments.filter((payment) => payment.status.toUpperCase() === "PENDING").length;
    const paidTotal = successful.reduce((total, payment) => total + Number(payment.amount || 0), 0);
    return {
      paidTotal,
      successfulCount: successful.length,
      pendingCount,
      averagePaid: successful.length ? paidTotal / successful.length : 0,
      successRate: payments.length ? Math.round(successful.length / payments.length * 100) : 0,
    };
  }, [payments]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p>
          <h1 className="mt-1 text-xl font-bold">Food order payments</h1>
          <p className="mt-1 text-xs text-muted">Restaurant order transactions only. Payment records are read-only and scoped to your assigned property.</p>
        </div>
        <Button type="button" variant="outline" disabled={loading} onClick={() => setRefreshVersion((version) => version + 1)}>Refresh</Button>
      </header>

      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}

      <section aria-label="Restaurant payment analytics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Surface className="p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Net paid</p><p className="mt-2 text-xl font-bold text-forest">{formatMoney(analytics.paidTotal, "INR")}</p><p className="mt-1 text-[10px] text-muted">Successful food-order payments</p></Surface>
        <Surface className="p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Transactions</p><p className="mt-2 text-xl font-bold">{payments.length.toLocaleString("en-IN")}</p><p className="mt-1 text-[10px] text-muted">Records in this ledger</p></Surface>
        <Surface className="p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Successful payments</p><p className="mt-2 text-xl font-bold text-forest">{analytics.successfulCount.toLocaleString("en-IN")}</p><p className="mt-1 text-[10px] text-muted">{analytics.successRate}% of recorded transactions</p></Surface>
        <Surface className="p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Pending · average paid</p><p className="mt-2 text-xl font-bold">{analytics.pendingCount.toLocaleString("en-IN")} <span className="text-sm font-medium text-muted">· {formatMoney(analytics.averagePaid, "INR")}</span></p><p className="mt-1 text-[10px] text-muted">Pending count · average successful payment</p></Surface>
      </section>

      <Surface className="overflow-hidden p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="text-sm font-semibold">Restaurant payment ledger</h2>
            <p className="mt-1 text-[10px] text-muted">Showing {filteredPayments.length} of {payments.length} payments. Updates automatically every 30 seconds.</p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search order, bill, guest, restaurant" aria-label="Search restaurant order payments" className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-white px-3 text-[10px] sm:flex-none" />
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter restaurant order payments by status" className="h-9 rounded-lg border border-line bg-white px-3 text-[10px]">
              <option value="ALL">All payment statuses</option>
              {PAYMENT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>
        </div>

        {loading && !payments.length ? (
          <div role="status" className="p-10 text-center text-xs text-muted">Loading restaurant order payments…</div>
        ) : filteredPayments.length ? (
          <div className="max-h-[760px] overflow-auto">
            <table className="w-full min-w-[1700px] border-collapse text-left text-[10px]">
              <thead className="sticky top-0 z-10 bg-mist text-[9px] uppercase tracking-wide text-muted"><tr>
                <th className="px-3 py-3 font-semibold">Payment ID</th><th className="px-3 py-3 font-semibold">Bill no.</th><th className="px-3 py-3 font-semibold">Order code</th><th className="px-3 py-3 font-semibold">Guest & contact</th><th className="px-3 py-3 font-semibold">Property</th><th className="px-3 py-3 font-semibold">Restaurant</th><th className="px-3 py-3 font-semibold">Reservation / table</th><th className="px-3 py-3 font-semibold">Items</th><th className="px-3 py-3 font-semibold">Order status</th><th className="px-3 py-3 font-semibold">Payment method</th><th className="px-3 py-3 font-semibold">Paid at</th><th className="px-3 py-3 text-right font-semibold">Order total</th><th className="px-3 py-3 text-right font-semibold">Paid amount</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3 font-semibold">Transaction / receipt</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {filteredPayments.map((payment) => (
                  <tr key={payment.id} className="align-top hover:bg-mist/60">
                    <td className="max-w-[140px] break-all px-3 py-3 font-mono text-muted">{payment.id}</td>
                    <td className="px-3 py-3 font-semibold text-forest">{payment.metadata?.billNumber || "—"}</td>
                    <td className="px-3 py-3 font-semibold">{payment.bookingCode || "—"}</td>
                    <td className="px-3 py-3"><p className="font-semibold">{payment.guestName || "Guest"}</p><p className="mt-1 text-muted">{payment.guestPhone || "—"}</p><p className="mt-1 text-muted">{payment.guestEmail || "—"}</p></td>
                    <td className="px-3 py-3">{payment.hotelName || payment.hotelId || "—"}</td>
                    <td className="px-3 py-3">{payment.restaurantName || payment.restaurantId || "—"}</td>
                    <td className="px-3 py-3"><p>{payment.reservationCode || "—"}</p><p className="mt-1 text-muted">{payment.tableNumber ? `Table ${payment.tableNumber}` : "—"}</p></td>
                    <td className="min-w-[220px] px-3 py-3">{payment.items?.length ? <ul className="space-y-1">{payment.items.map((item, index) => <li key={`${item.menuItemId || item.name}-${index}`} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}</span><span className="whitespace-nowrap">{formatMoney(Number(item.lineTotal ?? item.unitPrice * item.quantity), payment.currency)}</span></li>)}</ul> : "—"}</td>
                    <td className="px-3 py-3">{payment.orderStatus?.replace(/_/g, " ") || "—"}</td>
                    <td className="px-3 py-3">{payment.paymentMethod || payment.provider || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatDateTime(payment.paidAt || payment.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{formatMoney(Number(payment.orderTotal ?? payment.amount), payment.currency)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold">{formatMoney(payment.amount, payment.currency)}</td>
                    <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 font-bold ${statusClass(payment.status)}`}>{payment.status.replace(/_/g, " ")}</span></td>
                    <td className="max-w-[190px] break-all px-3 py-3"><p>{payment.metadata?.transactionId || "—"}</p>{payment.receiptUrl && <a className="mt-1 inline-block font-semibold text-forest underline" href={payment.receiptUrl} target="_blank" rel="noreferrer">View receipt</a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-10 text-center text-xs text-muted">{payments.length ? "No restaurant payments match your filters." : "No restaurant food-order payment records are available for your assigned property yet."}</div>
        )}
      </Surface>
    </div>
  );
}
