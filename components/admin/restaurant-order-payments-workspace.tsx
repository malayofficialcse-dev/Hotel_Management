"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Surface } from "@/components/ui";
import { api, type RestaurantOrderPaymentRecord } from "@/lib/api-client";

const PAYMENT_STATUSES = ["SUCCESS", "PENDING", "FAILED", "CANCELLED"];

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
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
        payment.bookingCode,
        payment.guestName,
        payment.guestEmail,
        payment.restaurantName,
        payment.hotelName,
        payment.tableNumber,
        payment.reservationCode,
        payment.id,
      ].some((value) => value?.toLowerCase().includes(query));
    });
  }, [payments, search, statusFilter]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p>
          <h1 className="mt-1 text-xl font-bold">Food order payments</h1>
          <p className="mt-1 text-xs text-muted">Restaurant order transactions only. Payment records are read-only and scoped to your assigned property.</p>
        </div>
        <Button type="button" variant="outline" disabled={loading} onClick={() => setRefreshVersion((version) => version + 1)}>
          Refresh
        </Button>
      </header>

      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}

      <Surface className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="text-sm font-semibold">Restaurant payment ledger</h2>
            <p className="mt-1 text-[10px] text-muted">
              Showing {filteredPayments.length} of {payments.length} payments. Updates automatically every 30 seconds.
            </p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order, guest, restaurant"
              aria-label="Search restaurant order payments"
              className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-white px-3 text-[10px] sm:flex-none"
            />
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter restaurant order payments by status"
              className="h-9 rounded-lg border border-line bg-white px-3 text-[10px]"
            >
              <option value="ALL">All payment statuses</option>
              {PAYMENT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>
        </div>

        {loading && !payments.length ? (
          <div role="status" className="p-10 text-center text-xs text-muted">Loading restaurant order payments…</div>
        ) : filteredPayments.length ? (
          <div className="max-h-[760px] space-y-3 overflow-y-auto p-4">
            {filteredPayments.map((payment) => (
              <article key={payment.id} className="rounded-lg border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold">{payment.bookingCode || "Restaurant order"} · {payment.restaurantName || "Restaurant"}</h3>
                    <p className="mt-1 text-[10px] text-muted">
                      {payment.guestName || "Guest"}
                      {payment.guestPhone ? ` · ${payment.guestPhone}` : ""}
                      {payment.guestEmail ? ` · ${payment.guestEmail}` : ""}
                    </p>
                    <p className="mt-1 text-[10px] text-muted">
                      {[payment.hotelName || payment.hotelId, payment.reservationCode ? `Reservation ${payment.reservationCode}` : "", payment.tableNumber ? `Table ${payment.tableNumber}` : ""].filter(Boolean).join(" · ") || "Property and table details unavailable"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {payment.orderStatus && (
                      <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[9px] font-bold text-sky-800">
                        Order {payment.orderStatus.replaceAll("_", " ")}
                      </span>
                    )}
                    <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${
                      payment.status.toUpperCase() === "SUCCESS" ? "bg-mint text-forest"
                        : ["FAILED", "CANCELLED"].includes(payment.status.toUpperCase()) ? "bg-blush text-red-800"
                          : "bg-amber-50 text-amber-800"
                    }`}>
                      {payment.status.replaceAll("_", " ")}
                    </span>
                  </div>
                </div>

                {payment.items?.length ? (
                  <ul className="mt-3 space-y-1 border-t border-line pt-3">
                    {payment.items.map((item, index) => (
                      <li key={`${item.menuItemId || item.name}-${index}`} className="flex flex-wrap justify-between gap-2 text-[10px] text-muted">
                        <span>{item.quantity} × {item.name}</span>
                        <span>{formatMoney(Number(item.lineTotal ?? item.unitPrice * item.quantity), payment.currency)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
                  <div className="space-y-1 text-[10px] text-muted">
                    <p>Payment {payment.paymentMethod || payment.provider || "—"} · {formatDateTime(payment.paidAt || payment.createdAt)}</p>
                    {payment.metadata?.billNumber && <p className="font-semibold text-ink">Bill {payment.metadata.billNumber}</p>}
                    {payment.metadata?.transactionId && <p>Transaction reference {payment.metadata.transactionId}</p>}
                    {payment.receiptUrl && (
                      <a className="font-semibold text-forest underline" href={payment.receiptUrl} target="_blank" rel="noreferrer">View receipt</a>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] text-muted">Order total {formatMoney(Number(payment.orderTotal ?? payment.amount), payment.currency)}</p>
                    <p className="mt-0.5 text-sm font-bold text-ink">
                      {payment.status.toUpperCase() === "SUCCESS" ? "Paid" : "Payment"} {formatMoney(payment.amount, payment.currency)}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="p-10 text-center text-xs text-muted">
            {payments.length ? "No restaurant payments match your filters." : "No restaurant food-order payment records are available for your assigned property yet."}
          </div>
        )}
      </Surface>
    </div>
  );
}
