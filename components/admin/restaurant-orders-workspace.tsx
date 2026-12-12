"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Surface } from "@/components/ui";
import { api, type AdminDiningOrder, type DiningOrder, type Restaurant, type UserSession } from "@/lib/api-client";
import { canPerform } from "@/lib/rbac";

type OrderAction = { status: DiningOrder["status"]; label: string };

const ORDER_ACTIONS: Partial<Record<DiningOrder["status"], OrderAction[]>> = {
  NEW: [{ status: "ACCEPTED", label: "Accept" }],
  ACCEPTED: [{ status: "PREPARING", label: "Start preparing" }],
  PREPARING: [{ status: "READY", label: "Mark ready" }],
  READY: [{ status: "SERVED", label: "Mark served" }],
  SERVED: [{ status: "COMPLETED", label: "Complete order" }],
};

const ORDER_STATUSES: DiningOrder["status"][] = [
  "NEW",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "SERVED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
];

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const formatMoney = (value: number | string) =>
  Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR" });

export function RestaurantOrdersWorkspace() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [orders, setOrders] = useState<AdminDiningOrder[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const canEditOrders = canPerform(user, "restaurantOrders", "edit");
  const selectedRestaurant = restaurants.find((restaurant) => restaurant._id === restaurantId) || null;

  useEffect(() => {
    let active = true;
    setUser(api.getUser());
    api.getAdminRestaurants()
      .then((rows) => {
        if (!active) return;
        setRestaurants(rows);
        setRestaurantId(rows[0]?._id || "");
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant access.");
      })
      .finally(() => {
        if (active && !restaurantId) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!restaurantId) {
      setOrders([]);
      return;
    }

    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const rows = await api.getAdminDiningOrders(restaurantId);
        if (!active) return;
        setOrders(rows);
        setError("");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant orders.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    setLoading(true);
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10_000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [restaurantId, refreshVersion]);

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "ALL" && order.status !== statusFilter) return false;
      if (!query) return true;
      return [
        order.order_code,
        order.guest_name,
        order.guest_phone,
        order.reservation_code,
        order.table_number,
      ].some((value) => value?.toLowerCase().includes(query));
    });
  }, [orders, search, statusFilter]);

  async function updateStatus(order: AdminDiningOrder, status: DiningOrder["status"]) {
    if (!canEditOrders || !restaurantId) return;
    setBusyOrderId(order.id);
    setError("");
    setNotice("");
    try {
      const updated = await api.updateAdminDiningOrderStatus(order.id, restaurantId, status);
      setOrders((current) => current.map((item) =>
        item.id === updated.id ? { ...item, ...updated } : item,
      ));
      setNotice(`Order ${updated.order_code} moved to ${updated.status.replaceAll("_", " ")}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this restaurant order.");
    } finally {
      setBusyOrderId("");
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p>
          <h1 className="mt-1 text-xl font-bold">Restaurant orders</h1>
          <p className="mt-1 text-xs text-muted">Track guest orders from placement through service and payment.</p>
        </div>
        <Button type="button" variant="outline" disabled={!restaurantId || Boolean(busyOrderId)} onClick={() => setRefreshVersion((version) => version + 1)}>
          Refresh
        </Button>
      </header>

      {restaurants.length > 1 && (
        <label className="block max-w-md text-[10px] font-semibold text-muted">
          RESTAURANT
          <select
            value={restaurantId}
            onChange={(event) => {
              setOrders([]);
              setRestaurantId(event.target.value);
            }}
            className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink"
          >
            {restaurants.map((restaurant) => (
              <option key={restaurant._id} value={restaurant._id}>{restaurant.name} · {restaurant.hotelId}</option>
            ))}
          </select>
        </label>
      )}
      {!restaurants.length && !loading && (
        <Surface className="p-5 text-sm text-muted">No restaurants are assigned to your account.</Surface>
      )}
      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-mint p-3 text-xs text-forest">{notice}</p>}

      {restaurantId && (
        <Surface className="overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
            <div>
              <h2 className="text-sm font-semibold">{selectedRestaurant?.name || "Restaurant"} · Orders</h2>
              <p className="mt-1 text-[10px] text-muted">Showing {filteredOrders.length} of {orders.length} orders. Updates automatically every 10 seconds.</p>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search order, guest, table"
                aria-label="Search restaurant orders"
                className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-white px-3 text-[10px] sm:flex-none"
              />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter restaurant orders by status"
                className="h-9 rounded-lg border border-line bg-white px-3 text-[10px]"
              >
                <option value="ALL">All statuses</option>
                {ORDER_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
              </select>
            </div>
          </div>

          {loading && !orders.length ? (
            <div role="status" className="p-10 text-center text-xs text-muted">Loading restaurant orders…</div>
          ) : filteredOrders.length ? (
            <div className="max-h-[720px] space-y-3 overflow-y-auto p-4">
              {filteredOrders.map((order) => (
                <article key={order.id} className="rounded-lg border border-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold">{order.order_code} · Table {order.table_number}</h3>
                      <p className="mt-1 text-[10px] text-muted">{order.guest_name} · {order.guest_phone} · Party of {order.party_size} · Reservation {order.reservation_code}</p>
                      <p className="mt-1 text-[9px] text-muted">Ordered {formatDateTime(order.created_at)} · Dining time {formatDateTime(order.reservation_starts_at)}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${
                      order.status === "NEW" ? "bg-mint text-forest"
                          : order.status === "REJECTED" || order.status === "CANCELLED" ? "bg-blush text-red-800"
                            : order.status === "COMPLETED" ? "bg-mist text-muted"
                              : "bg-sky-50 text-sky-800"
                    }`}>
                      {order.status.replaceAll("_", " ")}
                    </span>
                  </div>

                  <div className="mt-3 border-t border-line pt-3">
                    <ul className="space-y-1.5">
                      {order.items.map((item) => (
                        <li key={`${order.id}-${item.menuItemId}`} className="flex justify-between gap-3 text-[10px]">
                          <span>{item.quantity} × {item.name}</span>
                          <span className="whitespace-nowrap">{formatMoney(item.lineTotal)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                      <div className="text-[10px]">
                        <strong>Total {formatMoney(order.total)}</strong>
                        <span className="ml-2 text-muted">
                          {order.paid_at
                            ? `Paid ${formatDateTime(order.paid_at)}`
                            : order.status === "SERVED"
                              ? "Guest payment due"
                              : "Payment after serving"}
                        </span>
                      </div>
                      {canEditOrders && Boolean(ORDER_ACTIONS[order.status]?.some((action) => action.status !== "COMPLETED" || Boolean(order.paid_at))) && (
                        <div className="flex flex-wrap gap-2">
                          {ORDER_ACTIONS[order.status]?.filter((action) => action.status !== "COMPLETED" || Boolean(order.paid_at)).map((action) => (
                            <Button
                              key={action.status}
                              type="button"
                              variant="soft"
                              className="min-h-8 px-3 text-[9px]"
                              disabled={Boolean(busyOrderId)}
                              loading={busyOrderId === order.id}
                              onClick={() => void updateStatus(order, action.status)}
                            >
                              {action.label}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-muted">
              {orders.length ? "No orders match these filters." : "No restaurant orders yet."}
            </div>
          )}
        </Surface>
      )}
    </div>
  );
}
