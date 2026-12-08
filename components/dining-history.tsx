"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button, PageHeading, Surface } from "@/components/ui";
import { api, type RestaurantOrder, type RestaurantTableReservation, type UserSession } from "@/lib/api-client";

const formatPrice = (price: number) => `₹${price.toLocaleString("en-IN")}`;

export function DiningHistory() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [reservations, setReservations] = useState<RestaurantTableReservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [orderRows, reservationRows] = await Promise.all([
        api.getMyRestaurantOrders(),
        api.getMyRestaurantTableReservations(),
      ]);
      setOrders(orderRows);
      setReservations(reservationRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your dining history.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const syncUser = () => setUser(api.getUser());
    syncUser();
    window.addEventListener("stayease-user-updated", syncUser);
    return () => window.removeEventListener("stayease-user-updated", syncUser);
  }, []);

  useEffect(() => {
    if (user?.role === "CUSTOMER") void load();
    else setLoading(false);
  }, [user]);

  async function cancelOrder(order: RestaurantOrder) {
    setBusyId(order._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.cancelMyRestaurantOrder(order._id);
      setOrders((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setNotice(`${order.orderNumber} cancelled.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel this order.");
    } finally {
      setBusyId("");
    }
  }

  async function cancelReservation(reservation: RestaurantTableReservation) {
    setBusyId(reservation._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.cancelMyRestaurantTableReservation(reservation._id);
      setReservations((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setNotice("Table request cancelled.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel this table request.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <>
      <SiteHeader active="dining" />
      <main className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PageHeading eyebrow="RESTAURANT SERVICES" title="My Dining" description="Track your restaurant orders and table requests." />
          {user?.role === "CUSTOMER" && <Button variant="outline" className="min-h-9 px-4" loading={loading} onClick={() => void load()}>Refresh</Button>}
        </div>
        {error && <p role="alert" className="mt-5 rounded-[4px] bg-blush p-3 text-xs text-red-800">{error}</p>}
        {notice && <p role="status" className="mt-5 rounded-[4px] bg-mint p-3 text-xs text-forest">{notice}</p>}
        {!user && <Surface className="mt-6 p-6 text-center">
          <p className="text-sm">Sign in to view your dining activity.</p>
          <Link href="/auth/login" className="mt-3 inline-block text-xs font-semibold text-forest underline">Sign in</Link>
        </Surface>}
        {user && user.role !== "CUSTOMER" && <Surface className="mt-6 p-6 text-center text-sm">
          Dining orders and table requests are available to customer accounts.
        </Surface>}
        {user?.role === "CUSTOMER" && loading && <Surface className="mt-6 p-6 text-sm text-muted">Loading your dining history…</Surface>}
        {user?.role === "CUSTOMER" && !loading && (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section>
              <h2 className="mb-3 text-base font-semibold">Food orders <span className="text-xs font-normal text-muted">({orders.length})</span></h2>
              <div className="space-y-3">
                {!orders.length && <Surface className="p-5 text-xs text-muted">You have not placed restaurant orders yet.</Surface>}
                {orders.map((order) => (
                  <Surface key={order._id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{order.restaurantName} · {order.orderNumber}</h3><p className="mt-1 text-[10px] text-muted">{order.fulfillment === "DINE_IN" ? "Dine in" : "Takeaway"} · {new Date(order.createdAt).toLocaleString("en-IN")}</p></div>
                      <span className="rounded-full bg-mint px-2.5 py-1 text-[10px] font-semibold text-forest">{order.status}</span>
                    </div>
                    <ul className="mt-3 space-y-1 border-t border-line pt-3 text-xs">
                      {order.items.map((item) => <li key={item.menuItemId} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}</span><span>{formatPrice(item.lineTotal)}</span></li>)}
                    </ul>
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs"><span>Total · pay at restaurant</span><strong>{formatPrice(order.total)}</strong></div>
                    {order.note && <p className="mt-2 text-[10px] text-muted">Your note: {order.note}</p>}
                    {order.staffNote && <p className="mt-2 text-[10px] text-muted">Restaurant: {order.staffNote}</p>}
                    {order.status === "NEW" && <Button variant="outline" className="mt-3 min-h-8 px-3 text-red-700" loading={busyId === order._id} onClick={() => void cancelOrder(order)}>Cancel order</Button>}
                  </Surface>
                ))}
              </div>
            </section>
            <section>
              <h2 className="mb-3 text-base font-semibold">Table requests <span className="text-xs font-normal text-muted">({reservations.length})</span></h2>
              <div className="space-y-3">
                {!reservations.length && <Surface className="p-5 text-xs text-muted">You have not requested a restaurant table yet.</Surface>}
                {reservations.map((reservation) => (
                  <Surface key={reservation._id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{reservation.restaurantName} · {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"}</h3><p className="mt-1 text-[10px] text-muted">{reservation.date} at {reservation.time} · requested {new Date(reservation.createdAt).toLocaleDateString("en-IN")}</p></div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${reservation.status === "CONFIRMED" ? "bg-mint text-forest" : "bg-mist text-muted"}`}>{reservation.status}</span>
                    </div>
                    {reservation.staffNote && <p className="mt-2 text-[10px] text-muted">Restaurant: {reservation.staffNote}</p>}
                    {["PENDING", "CONFIRMED"].includes(reservation.status) && <Button variant="outline" className="mt-3 min-h-8 px-3 text-red-700" loading={busyId === reservation._id} onClick={() => void cancelReservation(reservation)}>Cancel request</Button>}
                  </Surface>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </>
  );
}
