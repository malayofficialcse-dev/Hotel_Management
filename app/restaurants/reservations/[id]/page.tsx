"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, Surface } from "@/components/ui";
import { api, type DiningOrder, type DiningReservation, type DiningTable, type Restaurant, type RestaurantOrderBill, type UserSession } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";

const money = (value: number) => `₹${value.toLocaleString("en-IN")}`;
const formatDateTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const dateTimeParts = (value: string) => {
  const date = new Date(value);
  return { date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`, time: `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}` };
};
const ORDER_PROGRESS: Array<{ status: DiningOrder["status"]; label: string }> = [
  { status: "NEW", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Preparing" },
  { status: "READY", label: "Ready" },
  { status: "SERVED", label: "Served" },
  { status: "COMPLETED", label: "Complete" },
];

export default function DiningReservationDetailsPage() {
  const params = useParams<{ id: string }>();
  const reservationId = params.id;
  const [reservation, setReservation] = useState<DiningReservation | null>(null);
  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);
  const [qrToken, setQrToken] = useState("");
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [hotelError, setHotelError] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [menuCategory, setMenuCategory] = useState("All");
  const [orders, setOrders] = useState<DiningOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [paidOrder, setPaidOrder] = useState("");
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewDismissed, setReviewDismissed] = useState(false);
  const [reviewMessage, setReviewMessage] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [orderNotice, setOrderNotice] = useState("");
  const [bills, setBills] = useState<Record<string, RestaurantOrderBill>>({});
  const [selectedBillOrderId, setSelectedBillOrderId] = useState("");
  const [billLoadingOrderId, setBillLoadingOrderId] = useState("");
  const [billErrors, setBillErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editParty, setEditParty] = useState(2);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editTables, setEditTables] = useState<DiningTable[]>([]);
  const [editTable, setEditTable] = useState("");
  const [savingReservation, setSavingReservation] = useState(false);
  const [cancelingReservation, setCancelingReservation] = useState(false);
  const [reservationNotice, setReservationNotice] = useState("");

  function beginEdit() {
    if (!reservation) return;
    const parts = dateTimeParts(reservation.starts_at);
    setEditDate(parts.date); setEditTime(parts.time); setEditParty(reservation.party_size);
    setEditName(reservation.guest_name); setEditEmail(reservation.guest_email || ""); setEditPhone(reservation.guest_phone);
    setEditTable(reservation.table_id); setEditing(true); setReservationNotice("");
  }

  const editStartsAt = useMemo(() => {
    const parsed = new Date(`${editDate}T${editTime}:00`);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "";
  }, [editDate, editTime]);

  useEffect(() => {
    if (!editing || !reservation || !editStartsAt) return;
    let active = true;
    api.getDiningTables(reservation.restaurant_id, editStartsAt, 90, editParty, reservation.id)
      .then((rows) => { if (active) setEditTables(rows); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load available tables."); });
    return () => { active = false; };
  }, [editing, reservation?.id, editStartsAt, editParty]);

  async function saveReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reservation || !editTable || !editStartsAt) return;
    setSavingReservation(true); setError("");
    try {
      const updated = await api.updateDiningReservation(reservation.id, { tableId: editTable, startsAt: editStartsAt, partySize: editParty, guestName: editName, guestEmail: editEmail, guestPhone: editPhone });
      setReservation(updated); setEditing(false); setReservationNotice("Your reservation was updated.");
      const pass = await api.getDiningReservationQr(reservation.id); setQrToken(pass.token);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update your reservation."); }
    finally { setSavingReservation(false); }
  }

  async function cancelReservation() {
    if (!reservation || !window.confirm("Cancel this table reservation? This will release the table for other guests.")) return;
    setCancelingReservation(true); setError("");
    try { const updated = await api.cancelDiningReservation(reservation.id); setReservation(updated); setQrToken(""); setReservationNotice("Your reservation was cancelled and the table is available again."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel your reservation."); }
    finally { setCancelingReservation(false); }
  }

  async function loadReservation() {
    const record = await api.getDiningReservation(reservationId);
    setReservation(record);
    setQrToken("");
    if (record.status === "CONFIRMED") {
      const pass = await api.getDiningReservationQr(reservationId);
      setQrToken(pass.token);
    }
    return record;
  }

  useEffect(() => {
    setCurrentUser(api.getUser());
    setPaidOrder(new URLSearchParams(window.location.search).get("paid") || "");
    let active = true;
    loadReservation().then(async (record) => {
      if (!active) return;
      const [restaurantResult, hotelResult] = await Promise.allSettled([
        api.getRestaurantById(record.restaurant_id),
        api.getHotel(record.hotel_id),
      ]);
      if (!active) return;
      if (restaurantResult.status === "fulfilled") setRestaurant(restaurantResult.value);
      else setError(restaurantResult.reason instanceof Error ? restaurantResult.reason.message : "Could not load restaurant details.");
      if (hotelResult.status === "fulfilled") setHotel(hotelResult.value);
      else setHotelError(hotelResult.reason instanceof Error ? hotelResult.reason.message : "Could not load hotel details.");
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load this restaurant reservation.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reservationId]);

  useEffect(() => {
    if (!reservation) return;
    let active = true;
    let inFlight = false;
    const refreshOrders = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const rows = await api.getMyDiningOrders();
        if (active) setOrders(rows.filter((order) => order.reservation_id === reservation.id));
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load your restaurant orders.");
      } finally {
        inFlight = false;
      }
    };
    void refreshOrders();
    const interval = window.setInterval(() => void refreshOrders(), 10_000);
    window.addEventListener("focus", refreshOrders);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshOrders);
    };
  }, [reservation?.id]);

  useEffect(() => {
    if (!reservationId || reservation?.status === "COMPLETED" || reservation?.status === "CANCELLED") return;
    const timer = window.setInterval(() => {
      void loadReservation().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not refresh this restaurant reservation.");
      });
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [reservationId, reservation?.status]);

  const total = useMemo(() => {
    if (!restaurant) return 0;
    return restaurant.menuItems.reduce((sum, item) => {
      const quantity = cart[item._id || ""] || 0;
      return sum + (item.isAvailable ? item.price * quantity : 0);
    }, 0);
  }, [cart, restaurant]);
  const paidReviewOrder = paidOrder
    ? orders.find((order) => order.order_code === paidOrder && Boolean(order.paid_at))
    : undefined;

  useEffect(() => {
    if (!paidReviewOrder) return;
    setReviewDismissed(window.localStorage.getItem(`stayease-restaurant-review-dismissed:${paidReviewOrder.id}`) === "true");
  }, [paidReviewOrder?.id]);

  async function submitRestaurantReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reservation || !paidReviewOrder || reviewRating < 1 || reviewSubmitting) return;
    setReviewSubmitting(true);
    setReviewError("");
    try {
      await api.createRestaurantReview(reservation.restaurant_id, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      window.localStorage.setItem(`stayease-restaurant-review-dismissed:${paidReviewOrder.id}`, "true");
      setReviewDismissed(true);
      setReviewMessage("Thanks for sharing your feedback.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not submit your review. Please try again.";
      if (message.toLowerCase().includes("already reviewed")) {
        window.localStorage.setItem(`stayease-restaurant-review-dismissed:${paidReviewOrder.id}`, "true");
        setReviewDismissed(true);
        setReviewMessage("You’ve already reviewed this restaurant. Thanks for your feedback.");
      } else {
        setReviewError(message);
      }
    } finally {
      setReviewSubmitting(false);
    }
  }

  function skipRestaurantReview() {
    if (!paidReviewOrder) return;
    window.localStorage.setItem(`stayease-restaurant-review-dismissed:${paidReviewOrder.id}`, "true");
    setReviewDismissed(true);
  }
  const availableMenuItems = useMemo(
    () => restaurant?.menuItems.filter((item): item is typeof item & { _id: string } => item.isAvailable && Boolean(item._id)) || [],
    [restaurant],
  );
  const menuCategories = useMemo(
    () => ["All", ...new Set(availableMenuItems.map((item) => item.category).filter(Boolean))],
    [availableMenuItems],
  );
  const visibleMenuItems = useMemo(
    () => menuCategory === "All" ? availableMenuItems : availableMenuItems.filter((item) => item.category === menuCategory),
    [availableMenuItems, menuCategory],
  );
  const selectedBill = selectedBillOrderId ? bills[selectedBillOrderId] : undefined;
  const selectedBillOrder = orders.find((order) => order.id === selectedBillOrderId);

  async function submitOrder() {
    if (!reservation || reservation.status !== "CHECKED_IN" || !Object.values(cart).some(Boolean)) return;
    setPlacing(true);
    setError("");
    setOrderNotice("");
    try {
      const order = await api.createDiningOrder(
        reservation.id,
        Object.entries(cart).filter(([, quantity]) => quantity > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
      );
      setOrders((current) => [order, ...current.filter((item) => item.id !== order.id)]);
      setCart({});
      setOrderNotice(`Order ${order.order_code} placed. Payment will be available after it is served.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not place your order.");
    } finally {
      setPlacing(false);
    }
  }

  async function toggleBill(order: DiningOrder) {
    if (selectedBillOrderId === order.id) {
      setSelectedBillOrderId("");
      return;
    }
    setSelectedBillOrderId(order.id);
    if (bills[order.id]) return;

    setBillLoadingOrderId(order.id);
    setBillErrors((current) => ({ ...current, [order.id]: "" }));
    try {
      const bill = await api.getRestaurantOrderBill(order.id);
      setBills((current) => ({ ...current, [order.id]: bill }));
    } catch (cause) {
      setBillErrors((current) => ({
        ...current,
        [order.id]: cause instanceof Error ? cause.message : "Could not load this bill.",
      }));
      setSelectedBillOrderId("");
    } finally {
      setBillLoadingOrderId("");
    }
  }

  useEffect(() => {
    if (!paidOrder) return;
    const order = orders.find((item) => item.order_code === paidOrder);
    if (!order || billErrors[order.id]) return;
    if (bills[order.id]) {
      if (selectedBillOrderId !== order.id) setSelectedBillOrderId(order.id);
      return;
    }
    if (selectedBillOrderId !== order.id) void toggleBill(order);
  }, [paidOrder, orders, bills, billErrors, selectedBillOrderId, toggleBill]);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] w-full max-w-none px-5 py-9">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT RESERVATION</p>
            <h1 className="mt-2 text-2xl font-semibold">Your table booking</h1>
          </div>
          <Link href="/restaurants/reservations" className="inline-flex min-h-10 items-center rounded-lg border border-forest px-4 text-xs font-semibold text-forest">My Tables</Link>
        </div>

        {!loading && error && <p role="alert" className="mt-5 rounded-lg bg-blush p-4 text-sm text-red-800">{error}</p>}
        {!loading && reservation && (
          <>
          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-5">
              <Surface className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="rounded-full bg-mint px-2.5 py-1 text-[9px] font-bold text-forest">{reservation.guest_type === "INTERNAL" ? "HOTEL GUEST" : "OUTSIDE GUEST"}</span>
                    <h2 className="mt-3 text-lg font-semibold">{reservation.restaurant_name}</h2>
                    <p className="mt-1 text-xs text-muted">Reservation {reservation.reservation_code}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-[10px] font-bold ${reservation.status === "CHECKED_IN" ? "bg-mint text-forest" : "bg-butter text-charcoal"}`}>{reservation.status.replaceAll("_", " ")}</span>
                </div>
                <div className="mt-5 grid gap-3 border-t border-line pt-4 sm:grid-cols-3">
                  <div><p className="text-[9px] font-bold tracking-wider text-muted">TABLE</p><p className="mt-1 text-sm font-semibold">{reservation.table_number} · up to {reservation.capacity} · {reservation.shape.toLowerCase()}</p></div>
                  <div><p className="text-[9px] font-bold tracking-wider text-muted">BOOKING TIME</p><p className="mt-1 text-sm font-semibold">{formatDateTime(reservation.starts_at)} – {formatDateTime(reservation.ends_at)}</p></div>
                  <div><p className="text-[9px] font-bold tracking-wider text-muted">PARTY</p><p className="mt-1 text-sm font-semibold">{reservation.party_size} guests</p></div>
                </div>
                {(reservation.checked_in_at || reservation.checked_out_at) && (
                  <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                    {reservation.checked_in_at && <div><p className="text-[9px] font-bold tracking-wider text-muted">CHECKED IN</p><p className="mt-1 text-xs font-semibold">{formatDateTime(reservation.checked_in_at)}</p></div>}
                    {reservation.checked_out_at && <div><p className="text-[9px] font-bold tracking-wider text-muted">CHECKED OUT</p><p className="mt-1 text-xs font-semibold">{formatDateTime(reservation.checked_out_at)}</p></div>}
                  </div>
                )}
                {reservationNotice && <p role="status" className="mt-4 rounded-lg bg-mint p-3 text-xs font-semibold text-forest">{reservationNotice}</p>}
                {currentUser?.role === "CUSTOMER" && reservation.user_id === currentUser.id && reservation.status === "CONFIRMED" && new Date(reservation.starts_at).getTime() > Date.now() && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                    <button type="button" onClick={beginEdit} className="rounded-lg border border-forest px-4 py-2 text-xs font-semibold text-forest">Edit reservation</button>
                    <button type="button" onClick={() => void cancelReservation()} disabled={cancelingReservation} className="rounded-lg border border-red-300 px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-60">{cancelingReservation ? "Cancelling…" : "Cancel reservation"}</button>
                  </div>
                )}
                {paidOrder && <p role="status" className="mt-4 rounded-lg bg-mint p-3 text-xs font-semibold text-forest">Payment complete for order {paidOrder}.</p>}
                {reviewMessage && <p role="status" className="mt-3 rounded-lg bg-mint p-3 text-xs font-semibold text-forest">{reviewMessage}</p>}
                {paidReviewOrder && currentUser?.role === "CUSTOMER" && reservation.user_id === currentUser.id && !reviewDismissed && (
                  <form onSubmit={(event) => void submitRestaurantReview(event)} className="mt-4 rounded-xl border border-line bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold">How was your dining experience?</h3>
                        <p className="mt-1 text-[10px] text-muted">Your payment is complete. Leave a rating, with an optional comment.</p>
                      </div>
                      <span className="rounded-full bg-mint px-2.5 py-1 text-[9px] font-bold text-forest">ORDER PAID</span>
                    </div>
                    <div className="mt-3 flex gap-1" role="group" aria-label="Rating">
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <button key={rating} type="button" aria-label={`${rating} star${rating === 1 ? "" : "s"}`} aria-pressed={reviewRating === rating} onClick={() => setReviewRating(rating)} className={`rounded-md px-1.5 py-1 text-2xl leading-none ${rating <= reviewRating ? "text-amber-500" : "text-slate-300"}`}>
                          ★
                        </button>
                      ))}
                    </div>
                    <label className="mt-3 block text-[10px] font-semibold text-muted">
                      TELL US MORE (OPTIONAL)
                      <textarea value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength={3000} rows={3} placeholder="What did you enjoy about the food or service?" className="mt-1.5 w-full rounded-lg border border-line bg-white px-3 py-2 text-xs text-ink" />
                    </label>
                    {reviewError && <p role="alert" className="mt-3 rounded-lg bg-blush p-3 text-xs text-red-800">{reviewError}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="submit" loading={reviewSubmitting} disabled={reviewRating < 1 || reviewSubmitting}>Submit review</Button>
                      <button type="button" onClick={skipRestaurantReview} disabled={reviewSubmitting} className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-muted disabled:opacity-60">Skip for now</button>
                    </div>
                  </form>
                )}
              </Surface>

              {editing && (
                <Surface className="p-5">
                  <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Edit your reservation</h2><button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold text-muted underline">Close</button></div>
                  <form onSubmit={(event) => void saveReservation(event)} className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="text-[10px] font-semibold text-muted">DATE<input type="date" required min={dateTimeParts(new Date().toISOString()).date} value={editDate} onChange={(event) => setEditDate(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                    <label className="text-[10px] font-semibold text-muted">TIME<input type="time" required value={editTime} onChange={(event) => setEditTime(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                    <label className="text-[10px] font-semibold text-muted">GUESTS<select value={editParty} onChange={(event) => setEditParty(Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">{Array.from({ length: 12 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "guest" : "guests"}</option>)}</select></label>
                    <label className="text-[10px] font-semibold text-muted">TABLE<select required value={editTable} onChange={(event) => setEditTable(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink"><option value="">Choose an available table</option>{editTables.filter((table) => table.available).map((table) => <option key={table.id} value={table.id}>Table {table.table_number} · up to {table.capacity}</option>)}</select></label>
                    <label className="text-[10px] font-semibold text-muted">GUEST NAME<input required value={editName} onChange={(event) => setEditName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                    <label className="text-[10px] font-semibold text-muted">EMAIL<input type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                    <label className="text-[10px] font-semibold text-muted">CONTACT PHONE<input required type="tel" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                    <div className="flex items-end"><Button type="submit" loading={savingReservation} disabled={!editTable || !editTables.some((table) => table.id === editTable && table.available)} className="w-full">Save changes</Button></div>
                  </form>
                  <p className="mt-3 text-[10px] text-muted">The booking duration remains 90 minutes. Saving refreshes your check-in QR pass immediately.</p>
                </Surface>
              )}

              <Surface className="grid gap-5 p-5 sm:grid-cols-2">
                <section>
                  <h2 className="text-[10px] font-bold tracking-wider text-muted">HOTEL</h2>
                  <p className="mt-2 text-sm font-semibold">{hotel?.name || reservation.hotel_id}</p>
                  {hotel?.city && <p className="mt-1 text-xs text-muted">{hotel.city}</p>}
                  {hotel?.location && <p className="mt-1 text-xs text-muted">{hotel.location}</p>}
                  {hotelError && <p role="alert" className="mt-2 text-[10px] text-red-700">{hotelError}</p>}
                </section>
                <section>
                  <h2 className="text-[10px] font-bold tracking-wider text-muted">RESTAURANT</h2>
                  <p className="mt-2 text-sm font-semibold">{restaurant?.name || reservation.restaurant_name}</p>
                  {restaurant?.cuisine.length ? <p className="mt-1 text-xs text-muted">{restaurant.cuisine.join(" · ")}</p> : null}
                  {restaurant?.address && <p className="mt-1 text-xs text-muted">{restaurant.address}</p>}
                  {restaurant?.openingHours && <p className="mt-1 text-xs text-muted">Hours: {restaurant.openingHours}</p>}
                  {restaurant?.phone && <p className="mt-1 text-xs text-muted">Phone: {restaurant.phone}</p>}
                  {restaurant?.description && <p className="mt-2 text-xs leading-5 text-muted">{restaurant.description}</p>}
                </section>
              </Surface>

              <Surface className="grid gap-3 p-5 sm:grid-cols-2">
                <div><p className="text-[9px] font-bold tracking-wider text-muted">GUEST NAME</p><p className="mt-1 text-xs font-semibold">{reservation.guest_name}</p></div>
                <div><p className="text-[9px] font-bold tracking-wider text-muted">CONTACT</p><p className="mt-1 text-xs font-semibold">{reservation.guest_email || "No email provided"} · {reservation.guest_phone}</p></div>
                <div><p className="text-[9px] font-bold tracking-wider text-muted">RESERVATION CODE</p><p className="mt-1 text-xs font-semibold">{reservation.reservation_code}</p></div>
                {reservation.room_booking_id && <div><p className="text-[9px] font-bold tracking-wider text-muted">ROOM BOOKING</p><p className="mt-1 text-xs font-semibold">{reservation.room_booking_id}</p></div>}
              </Surface>

              {reservation.status === "CHECKED_IN" ? (
                <Surface className="p-5">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div><h2 className="text-base font-semibold">Order from the menu</h2><p className="mt-1 text-xs text-muted">Choose dishes from {restaurant?.name || "your restaurant"} and place your order here. Payment is due only after it is served.</p></div>
                    <span className="text-xs font-semibold text-forest">{money(total)}</span>
                  </div>
                  {orderNotice && <p role="status" className="mt-3 rounded-lg bg-mint p-3 text-xs font-semibold text-forest">{orderNotice}</p>}
                  {availableMenuItems.length ? (
                    <>
                      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
                        {menuCategories.map((category) => (
                          <button
                            key={category}
                            type="button"
                            aria-pressed={menuCategory === category}
                            onClick={() => setMenuCategory(category)}
                            className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-semibold ${menuCategory === category ? "border-forest bg-forest text-white" : "border-line bg-white text-muted"}`}
                          >
                            {category}
                          </button>
                        ))}
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {visibleMenuItems.map((item) => (
                          <article key={item._id} className="overflow-hidden rounded-lg border border-line bg-white">
                            <div className="grid grid-cols-[96px_minmax(0,1fr)]">
                              {item.image ? (
                                <img src={item.image} alt={item.name} loading="lazy" className="h-full min-h-[112px] w-full object-cover" />
                              ) : (
                                <div aria-hidden="true" className="grid min-h-[112px] place-items-center bg-mist text-2xl">🍽</div>
                              )}
                              <div className="flex min-w-0 flex-col justify-between gap-2 p-3">
                                <div className="min-w-0">
                                  <div className="flex items-start justify-between gap-2">
                                    <h3 className="text-xs font-semibold">{item.name}</h3>
                                    <span className="shrink-0 text-[10px] font-bold text-forest">{money(item.price)}</span>
                                  </div>
                                  <p className="mt-1 text-[9px] text-muted">{item.category}</p>
                                  {item.description && <p className="mt-1 line-clamp-2 text-[9px] leading-4 text-muted">{item.description}</p>}
                                  {item.dietaryTags?.length ? <p className="mt-1 text-[8px] font-medium text-forest">{item.dietaryTags.join(" · ")}</p> : null}
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => setCart((current) => ({ ...current, [item._id]: Math.max(0, (current[item._id] || 0) - 1) }))} className="h-7 w-7 rounded-full border border-line text-sm">−</button>
                                  <span className="w-4 text-center text-xs">{cart[item._id] || 0}</span>
                                  <button type="button" aria-label={`Add one ${item.name}`} onClick={() => setCart((current) => ({ ...current, [item._id]: (current[item._id] || 0) + 1 }))} className="h-7 w-7 rounded-full border border-forest text-sm text-forest">+</button>
                                </div>
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    </>
                  ) : <p className="mt-4 text-xs text-muted">This restaurant has no available menu items right now.</p>}
                  <Button type="button" onClick={() => void submitOrder()} disabled={!Object.values(cart).some(Boolean)} loading={placing} className="mt-4 w-full">Place order · {money(total)}</Button>
                </Surface>
              ) : (
                <Surface className="p-5">
                  <h2 className="text-sm font-semibold">What happens next?</h2>
                  <p className="mt-2 text-xs leading-5 text-muted">Show your QR pass to restaurant staff when you arrive. Once checked in, you can place menu orders here and pay after they are served.</p>
                </Surface>
              )}
            </div>

            <div className="space-y-5">
              <Surface className="h-fit p-5 text-center">
                <h2 className="text-sm font-semibold">Your check-in QR pass</h2>
                {reservation.status === "CONFIRMED" ? (
                  <>
                    <div className="mx-auto mt-4 inline-flex rounded-xl border border-line bg-white p-3">
                      <QRCodeSVG value={qrToken} size={210} level="Q" includeMargin />
                    </div>
                    <p className="mt-3 text-[10px] leading-4 text-muted">Show this QR pass to restaurant staff or their scanner at the entrance. It is valid for this reservation and does not contain your contact details.</p>
                  </>
                ) : reservation.status === "CHECKED_IN" ? (
                  <div className="mt-5 rounded-xl bg-mint p-5 text-sm font-semibold text-forest">
                    ✓ Checked in{reservation.checked_in_at ? ` at ${new Date(reservation.checked_in_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""}
                  </div>
                ) : reservation.status === "COMPLETED" ? (
                  <div className="mt-5 rounded-xl bg-mint p-5 text-sm font-semibold text-forest">
                    ✓ Checked out{reservation.checked_out_at ? ` at ${new Date(reservation.checked_out_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""}
                  </div>
                ) : (
                  <div className="mt-5 rounded-xl bg-mist p-5 text-sm font-semibold text-muted">{reservation.status.replaceAll("_", " ")}</div>
                )}
                <Link href="/restaurants" className="mt-4 inline-block text-[10px] font-semibold text-forest underline">Explore more restaurants</Link>
              </Surface>

              <Surface className="p-4">
                <div className="mb-3">
                  <h2 className="text-sm font-semibold">Your orders</h2>
                  <p className="mt-1 text-[10px] text-muted">Payment is available after staff marks an order served.</p>
                </div>
                {orders.length ? (
                  <div className="space-y-3">
                    {orders.map((order) => {
                      const currentStep = ORDER_PROGRESS.findIndex((step) => step.status === order.status);
                      return (
                        <article key={order.id} className="rounded-lg border border-line p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[10px] font-semibold">{order.order_code}</p>
                              <p className="mt-1 text-[9px] text-muted">{formatDateTime(order.created_at)}</p>
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="block rounded-full bg-mint px-2 py-1 text-[8px] font-bold text-forest">{order.status.replaceAll("_", " ")}</span>
                              <span className={`mt-1 block rounded-full px-2 py-1 text-[8px] font-bold ${
                                order.paid_at ? "bg-mint text-forest" : order.status === "SERVED" ? "bg-butter text-charcoal" : "bg-mist text-muted"
                              }`}>
                                {order.paid_at ? "PAID" : order.status === "SERVED" ? "PAYMENT DUE" : "UNPAID"}
                              </span>
                            </div>
                          </div>
                          {currentStep >= 0 && (
                            <div role="img" aria-label={`Order progress: ${order.status.replaceAll("_", " ")}`} className="mt-3 flex gap-1">
                              {ORDER_PROGRESS.map((step, index) => (
                                <span key={step.status} className={`h-1.5 flex-1 rounded-full ${index <= currentStep ? "bg-forest" : "bg-mist"}`} />
                              ))}
                            </div>
                          )}
                          <div className="mt-2 space-y-1">
                            {order.items.map((item) => (
                              <p key={`${order.id}-${item.menuItemId}`} className="flex justify-between gap-2 text-[9px] text-muted">
                                <span className="min-w-0 truncate">{item.quantity} × {item.name}</span>
                                <span className="shrink-0">{money(Number(item.lineTotal))}</span>
                              </p>
                            ))}
                          </div>
                          <div className="mt-2 border-t border-line pt-2">
                            <p className="text-[9px] font-semibold">Total · {money(Number(order.total))}</p>
                            <p className="mt-0.5 text-[9px] text-muted">
                              Payment: {order.paid_at ? `Paid ${formatDateTime(order.paid_at)}` : order.status === "SERVED" ? "Due now" : "Due after serving"}
                            </p>
                            {order.status === "SERVED" && !order.paid_at && (
                              <Link href={`/booking/payment?restaurantOrder=${encodeURIComponent(order.id)}`} className="mt-2 block rounded-lg bg-forest px-3 py-2 text-center text-[9px] font-semibold text-white">
                                Pay now · {money(Number(order.total))}
                              </Link>
                            )}
                            {order.paid_at && (
                              <button
                                type="button"
                                disabled={billLoadingOrderId === order.id}
                                aria-expanded={selectedBillOrderId === order.id}
                                onClick={() => void toggleBill(order)}
                                className="mt-2 w-full rounded-lg border border-forest px-3 py-2 text-[9px] font-semibold text-forest disabled:opacity-60"
                              >
                                {billLoadingOrderId === order.id
                                  ? "Loading bill…"
                                  : selectedBillOrderId === order.id
                                    ? "Hide bill"
                                    : "View bill"}
                              </button>
                            )}
                            {billErrors[order.id] && <p role="alert" className="mt-2 text-[9px] text-red-700">{billErrors[order.id]}</p>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-lg bg-mist p-3 text-[10px] text-muted">Your placed orders will appear here.</p>
                )}
              </Surface>
            </div>
          </div>
          {selectedBill && selectedBillOrder && (
            <Surface className="mt-5 p-5 sm:p-7" aria-label="Restaurant order bill">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div>
                  <p className="text-[9px] font-bold tracking-[1.4px] text-forest">PAID RESTAURANT BILL</p>
                  <h2 className="mt-1 text-lg font-semibold">{selectedBill.billNumber || `Bill · ${selectedBill.orderCode}`}</h2>
                  <p className="mt-1 text-[10px] text-muted">Order {selectedBill.orderCode} · Paid {formatDateTime(selectedBill.paidAt)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBillOrderId("")}
                  className="rounded-lg border border-line px-3 py-2 text-[10px] font-semibold text-muted"
                >
                  Close bill
                </button>
              </div>

              <div className="grid gap-4 border-b border-line py-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">HOTEL</p>
                  <p className="mt-1 text-xs font-semibold">{hotel?.name || reservation.hotel_id}</p>
                  {hotel?.location && <p className="mt-1 text-[10px] text-muted">{hotel.location}{hotel.city ? ` · ${hotel.city}` : ""}</p>}
                </div>
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">RESTAURANT</p>
                  <p className="mt-1 text-xs font-semibold">{restaurant?.name || reservation.restaurant_name}</p>
                  {restaurant?.address && <p className="mt-1 text-[10px] text-muted">{restaurant.address}</p>}
                </div>
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">GUEST</p>
                  <p className="mt-1 text-xs font-semibold">{reservation.guest_name}</p>
                  <p className="mt-1 text-[10px] text-muted">{reservation.guest_email || reservation.guest_phone}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">TABLE & RESERVATION</p>
                  <p className="mt-1 text-xs font-semibold">Table {reservation.table_number} · {reservation.reservation_code}</p>
                  <p className="mt-1 text-[10px] text-muted">{formatDateTime(reservation.starts_at)} – {formatDateTime(reservation.ends_at)}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">PAYMENT</p>
                  <p className="mt-1 text-xs font-semibold">{selectedBill.paymentMethod || selectedBill.provider}</p>
                  <p className="mt-1 break-all text-[10px] text-muted">Transaction {selectedBill.transactionId || selectedBill.paymentId}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold tracking-wider text-muted">ORDER PLACED</p>
                  <p className="mt-1 text-xs font-semibold">{formatDateTime(selectedBillOrder.created_at)}</p>
                  <p className="mt-1 text-[10px] text-muted">Party of {reservation.party_size} · {selectedBill.paymentStatus}</p>
                </div>
              </div>

              <div className="py-4">
                <h3 className="text-xs font-semibold">Items</h3>
                <div className="mt-3 space-y-2">
                  {selectedBill.items.map((item, index) => (
                    <div key={`${item.name}-${index}`} className="flex flex-wrap justify-between gap-2 text-xs">
                      <span className="text-muted">{item.quantity} × {item.name}</span>
                      <span className="font-medium">{money(Number(item.lineTotal))}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-4">
                <div className="text-[10px] text-muted">
                  <p>Bill number: {selectedBill.billNumber || selectedBill.orderCode}</p>
                  <p className="mt-1">Payment reference: {selectedBill.transactionId || selectedBill.paymentId}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-muted">Order total · {selectedBill.currency}</p>
                  <p className="mt-1 text-lg font-bold text-forest">{money(Number(selectedBill.amountPaid))}</p>
                </div>
              </div>
            </Surface>
          )}
          </>
        )}
      </main>
      <SiteFooter />
      {loading && (
        <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-[100] grid place-items-center bg-[#10251f]/95 p-6 text-white">
          <div className="flex items-center gap-4 rounded-xl border border-white/15 bg-[#18352c] p-6 shadow-2xl">
            <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            <div>
              <p className="text-sm font-semibold">Loading your reservation</p>
              <p className="mt-1 text-xs text-white/75">Preparing your check-in QR pass…</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
