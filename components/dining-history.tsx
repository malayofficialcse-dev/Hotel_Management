"use client";

import Link from "next/link";
import { Fragment, useEffect, useState, type FormEvent } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button, PageHeading, Surface } from "@/components/ui";
import { api, type DiningOrder, type DiningReservation, type RestaurantOrder, type RestaurantOrderBill, type RestaurantTableReservation, type UserSession } from "@/lib/api-client";

const formatPrice = (price: number) => `₹${price.toLocaleString("en-IN")}`;

export function DiningHistory() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [reservations, setReservations] = useState<RestaurantTableReservation[]>([]);
  const [diningOrders, setDiningOrders] = useState<DiningOrder[]>([]);
  const [diningReservations, setDiningReservations] = useState<DiningReservation[]>([]);
  const [bills, setBills] = useState<Record<string, RestaurantOrderBill>>({});
  const [openBillId, setOpenBillId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingOrderId, setEditingOrderId] = useState("");
  const [editingMenu, setEditingMenu] = useState<Array<{ _id: string; name: string; price: number; category: string; isAvailable: boolean }>>([]);
  const [editQuantities, setEditQuantities] = useState<Record<string, number>>({});
  const [editFulfillment, setEditFulfillment] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [editPhone, setEditPhone] = useState("");
  const [editNote, setEditNote] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [orderResult, reservationResult, diningOrdersResult, diningReservationsResult] = await Promise.allSettled([
        api.getMyRestaurantOrders(),
        api.getMyRestaurantTableReservations(),
        api.getMyDiningOrders(),
        api.getMyDiningReservations(),
      ]);
      if (orderResult.status === "rejected") throw orderResult.reason;
      if (reservationResult.status === "rejected") throw reservationResult.reason;
      const orderRows = orderResult.value;
      const reservationRows = reservationResult.value;
      const diningOrderRows = diningOrdersResult.status === "fulfilled" ? diningOrdersResult.value : [];
      const diningReservationRows = diningReservationsResult.status === "fulfilled" ? diningReservationsResult.value : [];
      setOrders(orderRows);
      setReservations(reservationRows);
      setDiningOrders(diningOrderRows);
      setDiningReservations(diningReservationRows);
      if (diningOrdersResult.status === "rejected" || diningReservationsResult.status === "rejected") {
        setError("Some newer dining history is temporarily unavailable. Your restaurant orders and table requests are shown below.");
      }
      const paidOrders = diningOrderRows.filter((order) => Boolean(order.paid_at));
      const billRows = await Promise.all(paidOrders.map(async (order) => {
        try { return [order.id, await api.getRestaurantOrderBill(order.id)] as const; }
        catch { return null; }
      }));
      setBills(Object.fromEntries(billRows.filter((row): row is NonNullable<typeof row> => row !== null)));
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
      setEditingOrderId("");
      setNotice(`${order.orderNumber} cancelled.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel this order.");
    } finally {
      setBusyId("");
    }
  }

  async function beginEditOrder(order: RestaurantOrder) {
    setBusyId(order._id);
    setError("");
    setNotice("");
    try {
      const restaurant = await api.getRestaurantById(order.restaurantId);
      const menu = restaurant.menuItems.flatMap((item) => item._id ? [{
          _id: item._id,
          name: item.name,
          price: item.price,
          category: item.category,
          isAvailable: item.isAvailable,
        }] : []);
      for (const item of order.items) {
        if (!menu.some((menuItem) => menuItem._id === item.menuItemId)) {
          menu.push({
            _id: item.menuItemId,
            name: item.name,
            price: item.price,
            category: "Previously ordered",
            isAvailable: false,
          });
        }
      }
      setEditingMenu(menu);
      setEditQuantities(Object.fromEntries(order.items.map((item) => [item.menuItemId, item.quantity])));
      setEditFulfillment(order.fulfillment);
      setEditPhone(order.customerPhone);
      setEditNote(order.note || "");
      setEditingOrderId(order._id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this restaurant's menu.");
    } finally {
      setBusyId("");
    }
  }

  async function saveOrder(order: RestaurantOrder, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const items = Object.entries(editQuantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (!items.length) {
      setError("Keep at least one available dish in your order.");
      return;
    }
    setBusyId(order._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.updateMyRestaurantOrder(order._id, {
        items,
        fulfillment: editFulfillment,
        phone: editPhone,
        note: editNote,
      });
      setOrders((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setEditingOrderId("");
      setNotice(`${updated.orderNumber} updated.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this order.");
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
          <PageHeading eyebrow="RESTAURANT SERVICES" title="My Dining" description="Track table bookings, reservation times, food orders, payments, and bills." />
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
          <div className="mt-6 space-y-8">
            <section>
              <h2 className="mb-3 text-base font-semibold">Restaurant table bookings <span className="text-xs font-normal text-muted">({reservations.length + diningReservations.length})</span></h2>
              <div className="grid gap-3 md:grid-cols-2">
                {diningReservations.map((reservation) => (
                  <Surface key={reservation.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{reservation.restaurant_name} · Table {reservation.table_number}</h3><p className="mt-1 text-[10px] text-muted">Reservation: {new Date(reservation.starts_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} – {new Date(reservation.ends_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {reservation.party_size} {reservation.party_size === 1 ? "guest" : "guests"}</p><p className="mt-1 text-[10px] text-muted">Booking {reservation.reservation_code}</p>{reservation.checked_in_at && <p className="mt-1 text-[10px] text-muted">Checked in: {new Date(reservation.checked_in_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>}{reservation.checked_out_at && <p className="mt-1 text-[10px] text-muted">Checked out: {new Date(reservation.checked_out_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>}</div>
                      <span className="rounded-full bg-mint px-2.5 py-1 text-[10px] font-semibold text-forest">{reservation.status.replace(/_/g, " ")}</span>
                    </div>
                    {reservation.note && <p className="mt-2 text-[10px] text-muted">Note: {reservation.note}</p>}
                  </Surface>
                ))}
                {reservations.map((reservation) => (
                  <Surface key={reservation._id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{reservation.restaurantName} · Table request</h3><p className="mt-1 text-[10px] text-muted">{reservation.date} at {reservation.time} · {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"}</p><p className="mt-1 text-[10px] text-muted">Requested {new Date(reservation.createdAt).toLocaleDateString("en-IN")}</p></div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${reservation.status === "CONFIRMED" ? "bg-mint text-forest" : "bg-mist text-muted"}`}>{reservation.status}</span>
                    </div>
                    {reservation.staffNote && <p className="mt-2 text-[10px] text-muted">Restaurant: {reservation.staffNote}</p>}
                    {["PENDING", "CONFIRMED"].includes(reservation.status) && <Button variant="outline" className="mt-3 min-h-8 px-3 text-red-700" loading={busyId === reservation._id} onClick={() => void cancelReservation(reservation)}>Cancel request</Button>}
                  </Surface>
                ))}
                {!reservations.length && !diningReservations.length && <Surface className="p-5 text-xs text-muted">No restaurant table bookings yet.</Surface>}
              </div>
            </section>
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
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs"><span>Total · {order.paymentStatus === "PAID" ? "paid" : "pay at restaurant"}</span><strong>{formatPrice(order.total)}</strong></div>
                    {order.note && <p className="mt-2 text-[10px] text-muted">Your note: {order.note}</p>}
                    {order.staffNote && <p className="mt-2 text-[10px] text-muted">Restaurant: {order.staffNote}</p>}
                    {order.status === "NEW" && order.paymentStatus === "DUE" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button variant="outline" className="min-h-8 px-3" loading={busyId === order._id && editingOrderId !== order._id} onClick={() => editingOrderId === order._id ? setEditingOrderId("") : void beginEditOrder(order)}>
                          {editingOrderId === order._id ? "Close editor" : "Edit order"}
                        </Button>
                        <Button variant="outline" className="min-h-8 px-3 text-red-700" loading={busyId === order._id && editingOrderId === order._id} onClick={() => void cancelOrder(order)}>Cancel order</Button>
                      </div>
                    )}
                    {editingOrderId === order._id && (
                      <form onSubmit={(event) => void saveOrder(order, event)} className="mt-4 space-y-3 rounded-[4px] border border-line bg-mist p-3">
                        <h4 className="text-xs font-semibold">Edit your order</h4>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="text-[10px] font-medium">Fulfilment
                            <select value={editFulfillment} onChange={(event) => setEditFulfillment(event.target.value as "DINE_IN" | "TAKEAWAY")} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs">
                              <option value="DINE_IN">Dine in</option><option value="TAKEAWAY">Takeaway</option>
                            </select>
                          </label>
                          <label className="text-[10px] font-medium">Contact phone
                            <input required type="tel" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs" />
                          </label>
                        </div>
                        <div className="space-y-2">
                          {editingMenu.map((item) => {
                            const quantity = editQuantities[item._id] || 0;
                            return <div key={item._id} className="flex items-center justify-between gap-3 rounded-[4px] border border-line bg-white p-2">
                              <div><p className="text-[11px] font-medium">{item.name}</p><p className="text-[9px] text-muted">{item.category} · {formatPrice(item.price)}{!item.isAvailable && " · currently unavailable"}</p></div>
                              <div className="flex items-center gap-2">
                                <button type="button" aria-label={`Remove one ${item.name}`} disabled={quantity === 0} onClick={() => setEditQuantities((values) => ({ ...values, [item._id]: Math.max(0, quantity - 1) }))} className="h-7 w-7 rounded border border-line text-sm disabled:opacity-40">−</button>
                                <span className="min-w-4 text-center text-xs">{quantity}</span>
                                <button type="button" aria-label={`Add one ${item.name}`} disabled={!item.isAvailable || quantity >= 20} onClick={() => setEditQuantities((values) => ({ ...values, [item._id]: quantity + 1 }))} className="h-7 w-7 rounded border border-line text-sm disabled:opacity-40">+</button>
                              </div>
                            </div>;
                          })}
                        </div>
                        <label className="block text-[10px] font-medium">Order note
                          <textarea maxLength={1000} rows={2} value={editNote} onChange={(event) => setEditNote(event.target.value)} className="mt-1 w-full rounded-[4px] border border-line bg-white p-2 text-xs" />
                        </label>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] text-muted">Updated total: {formatPrice(editingMenu.reduce((sum, item) => sum + item.price * (editQuantities[item._id] || 0), 0))}</p>
                          <Button type="submit" className="min-h-8 px-3" loading={busyId === order._id}>Save changes</Button>
                        </div>
                      </form>
                    )}
                  </Surface>
                ))}
              </div>
            </section>
            <section>
              <h2 className="mb-3 text-base font-semibold">Dining orders <span className="text-xs font-normal text-muted">({diningOrders.length})</span></h2>
              <div className="space-y-3">
                {!diningOrders.length && <Surface className="p-5 text-xs text-muted">No restaurant dining orders yet.</Surface>}
                {diningOrders.map((order) => {
                  const total = Number(order.total) || 0;
                  return <Surface key={order.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{diningReservations.find((reservation) => reservation.id === order.reservation_id)?.restaurant_name || "Restaurant dining order"} · {order.order_code}</h3><p className="mt-1 text-[10px] text-muted">{new Date(order.created_at).toLocaleString("en-IN")} · Reservation {order.reservation_id.slice(0, 8)}</p></div>
                      <span className="rounded-full bg-mint px-2.5 py-1 text-[10px] font-semibold text-forest">{order.status.replace(/_/g, " ")}</span>
                    </div>
                    <ul className="mt-3 space-y-1 border-t border-line pt-3 text-xs">{order.items.map((item, index) => <li key={`${item.menuItemId}-${index}`} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}</span><span>{formatPrice(item.lineTotal)}</span></li>)}</ul>
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs"><span>{order.paid_at ? "Paid" : order.status === "PENDING_PAYMENT" ? "Payment pending" : "Payment due"}</span><strong>{formatPrice(total)}</strong></div>
                  </Surface>;
                })}
              </div>
            </section>
            <section>
              <h2 className="mb-3 text-base font-semibold">Payment history <span className="text-xs font-normal text-muted">({diningOrders.length})</span></h2>
              <Surface className="overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] border-collapse text-left text-xs">
                    <thead className="bg-mist text-[10px] uppercase tracking-wide text-muted"><tr>
                      <th className="px-4 py-3 font-semibold">Payment date</th><th className="px-4 py-3 font-semibold">Payment / bill no.</th><th className="px-4 py-3 font-semibold">Order code</th><th className="px-4 py-3 font-semibold">Restaurant</th><th className="px-4 py-3 font-semibold">Amount</th><th className="px-4 py-3 font-semibold">Method</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">Bill</th>
                    </tr></thead>
                    <tbody className="divide-y divide-line">
                      {!diningOrders.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-muted">No restaurant payment history yet.</td></tr>}
                      {diningOrders.map((order) => {
                        const bill = bills[order.id];
                        const paid = Boolean(order.paid_at);
                        const restaurantName = diningReservations.find((reservation) => reservation.id === order.reservation_id)?.restaurant_name || "Restaurant";
                        return <Fragment key={order.id}>
                          <tr className="align-middle">
                            <td className="whitespace-nowrap px-4 py-3 text-muted">{paid && order.paid_at ? new Date(order.paid_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}</td>
                            <td className="px-4 py-3 font-mono">{bill?.paymentId || "—"}<span className="block pt-1 font-sans text-[10px] text-muted">{bill?.billNumber || "Bill pending"}</span></td>
                            <td className="px-4 py-3 font-semibold">{order.order_code}</td>
                            <td className="px-4 py-3">{restaurantName}</td>
                            <td className="whitespace-nowrap px-4 py-3 font-semibold">{formatPrice(Number(order.total) || 0)}</td>
                            <td className="px-4 py-3">{bill?.paymentMethod || (paid ? "Online payment" : "—")}</td>
                            <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${paid ? "bg-mint text-forest" : "bg-mist text-muted"}`}>{paid ? "PAID" : order.status === "PENDING_PAYMENT" ? "PENDING" : "DUE"}</span></td>
                            <td className="px-4 py-3">{paid && bill ? <button type="button" className="font-semibold text-forest underline" onClick={() => setOpenBillId(openBillId === order.id ? "" : order.id)}>{openBillId === order.id ? "Hide bill" : "View bill"}</button> : paid ? <span className="text-muted">Loading bill…</span> : "—"}</td>
                          </tr>
                          {openBillId === order.id && bill && <tr><td colSpan={8} className="bg-mist px-4 py-4"><div className="mx-auto max-w-3xl"><div className="flex flex-wrap justify-between gap-2"><strong>StayEase restaurant bill · {bill.billNumber || bill.orderCode}</strong><span className="text-muted">Transaction: {bill.transactionId || bill.paymentId}</span></div><div className="mt-3 space-y-2">{bill.items.map((item, index) => <div key={`${item.name}-${index}`} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}</span><span>{formatPrice(item.lineTotal)}</span></div>)}</div><div className="mt-3 flex justify-between border-t border-line pt-3 font-semibold"><span>Total paid</span><span>{formatPrice(bill.amountPaid)}</span></div></div></td></tr>}
                        </Fragment>;
                      })}
                    </tbody>
                  </table>
                </div>
              </Surface>
            </section>
          </div>
        )}
      </main>
    </>
  );
}
