"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { api, type DiningOrder, type DiningReservation, type DiningTable, type Restaurant, type UserSession } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";
import { canPerform } from "@/lib/rbac";
import { Button, Surface } from "@/components/ui";
import { RestaurantQrCamera } from "@/components/admin/restaurant-qr-camera";

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function walkInTime() {
  const date = new Date(Date.now() + 20 * 60_000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function localInstant(date: string, time: string) {
  const value = new Date(`${date}T${time}:00`);
  return Number.isFinite(value.getTime()) ? value.toISOString() : "";
}

function orderActions(status: DiningOrder["status"]): DiningOrder["status"][] {
  if (status === "NEW") return ["ACCEPTED", "REJECTED"];
  if (status === "ACCEPTED") return ["PREPARING"];
  if (status === "PREPARING") return ["READY"];
  if (status === "READY") return ["COMPLETED"];
  return [];
}

export function RestaurantFrontDeskWorkspace() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [reservations, setReservations] = useState<DiningReservation[]>([]);
  const [orders, setOrders] = useState<DiningOrder[]>([]);
  const [reservation, setReservation] = useState<DiningReservation | null>(null);
  const [reference, setReference] = useState("");
  const [orderCart, setOrderCart] = useState<Record<string, number>>({});
  const [walkInDate, setWalkInDate] = useState("");
  const [walkInTimeText, setWalkInTimeText] = useState("");
  const [walkInParty, setWalkInParty] = useState(2);
  const [walkInTableId, setWalkInTableId] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [walkInEmail, setWalkInEmail] = useState("");
  const [walkInAvailable, setWalkInAvailable] = useState<DiningTable[]>([]);
  const [walkInQr, setWalkInQr] = useState("");
  const [today, setToday] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canEdit = canPerform(user, "restaurants", "edit");
  const selectedRestaurant = restaurants.find((item) => item._id === restaurantId) || null;
  const reservationRestaurant = restaurants.find((item) => item._id === reservation?.restaurant_id) || null;

  useEffect(() => {
    let active = true;
    const localToday = localDateKey(new Date());
    setToday(localToday);
    setWalkInDate(localToday);
    setWalkInTimeText(walkInTime());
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
      .finally(() => { if (active) setLoading(false); });
    api.getHotels()
      .then((rows) => { if (active) setHotels(rows); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load hotel details.");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!restaurantId) {
      setReservations([]);
      setOrders([]);
      return;
    }
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const overview = await api.getAdminDiningOverview(restaurantId);
        if (!active) return;
        setReservations(overview.reservations);
        setOrders(overview.orders);
        setReservation((current) => current
          ? overview.reservations.find((item) => item.id === current.id) || current
          : null);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant reservations.");
      } finally {
        inFlight = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 15_000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [restaurantId, refreshVersion]);

  useEffect(() => {
    if (!selectedRestaurant || !walkInDate || !walkInTimeText) return;
    const startsAt = localInstant(walkInDate, walkInTimeText);
    if (!startsAt) return;
    let active = true;
    let inFlight = false;
    const refreshAvailability = async () => {
      if (!active || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const rows = await api.getDiningTables(selectedRestaurant._id, startsAt, 90, walkInParty);
        if (!active) return;
        const available = rows.filter((table) => table.available && table.capacity >= walkInParty);
        setWalkInAvailable(available);
        setWalkInTableId((current) => available.some((table) => table.id === current)
          ? current
          : available[0]?.id || "");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not refresh walk-in table availability.");
      } finally {
        inFlight = false;
      }
    };
    void refreshAvailability();
    const interval = window.setInterval(() => void refreshAvailability(), 3000);
    window.addEventListener("focus", refreshAvailability);
    document.addEventListener("visibilitychange", refreshAvailability);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshAvailability);
      document.removeEventListener("visibilitychange", refreshAvailability);
    };
  }, [selectedRestaurant, walkInDate, walkInTimeText, walkInParty]);

  async function lookupReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = reference.trim();
    if (!value) return;
    setBusy("lookup");
    setError("");
    setNotice("");
    try {
      const record = await api.lookupAdminDiningReservation(value);
      setReservation(record);
      setReference(record.reservation_code);
      setOrderCart({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not find this restaurant reservation.");
    } finally {
      setBusy("");
    }
  }

  async function scanReservation(token: string) {
    setBusy("check-in");
    setError("");
    setNotice("");
    try {
      const record = await api.verifyDiningQr(token);
      setReservation(record);
      setReference(record.reservation_code);
      setOrderCart({});
      setNotice(`${record.guest_name} checked in at table ${record.table_number}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check in this restaurant pass.");
    } finally {
      setBusy("");
    }
  }

  async function updateCheckIn(status: "check-in" | "check-out") {
    if (!reservation || !canEdit) return;
    setBusy(status);
    setError("");
    setNotice("");
    let updated: DiningReservation;
    try {
      updated = status === "check-in"
        ? await api.checkInAdminDiningReservation(reservation.id)
        : await api.checkOutAdminDiningReservation(reservation.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not ${status} this reservation.`);
      setBusy("");
      return;
    }
    setReservation(updated);
    setNotice(status === "check-in"
      ? `${updated.guest_name} checked in at table ${updated.table_number}.`
      : `${updated.guest_name} checked out from table ${updated.table_number}.`);
    setBusy("");
    if (restaurantId) {
      try {
        const overview = await api.getAdminDiningOverview(restaurantId);
        setReservations(overview.reservations);
        setOrders(overview.orders);
      } catch (cause) {
        setError(cause instanceof Error
          ? `Reservation updated, but the list could not refresh: ${cause.message}`
          : "Reservation updated, but the list could not refresh.");
      }
    }
  }

  async function createStaffOrder() {
    if (!reservation || !canEdit) return;
    const items = Object.entries(orderCart)
      .filter(([, quantity]) => quantity > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (!items.length) return;
    setBusy("order");
    setError("");
    let order: DiningOrder;
    try {
      order = await api.createAdminDiningOrder(reservation.id, items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this restaurant order.");
      return;
    } finally {
      setBusy("");
    }
    setOrderCart({});
    setNotice(`${order.order_code} created. Continue to payment before sending it to the kitchen.`);
    try {
      const overview = await api.getAdminDiningOverview(restaurantId);
      setOrders(overview.orders);
    } catch (cause) {
      setError(cause instanceof Error
        ? `Order created, but the queue could not refresh: ${cause.message}`
        : "Order created, but the queue could not refresh.");
    }
  }

  async function advanceOrder(order: DiningOrder, status: DiningOrder["status"]) {
    setBusy(order.id);
    setError("");
    try {
      await api.updateDiningOrderStatus(order.id, status);
      setNotice(`${order.order_code} moved to ${status.toLowerCase().replaceAll("_", " ")}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update order status.");
      setBusy("");
      return;
    }
    setBusy("");
    try {
      const overview = await api.getAdminDiningOverview(restaurantId);
      setOrders(overview.orders);
    } catch (cause) {
      setError(cause instanceof Error
        ? `Order updated, but the queue could not refresh: ${cause.message}`
        : "Order updated, but the queue could not refresh.");
    }
  }

  async function createWalkIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRestaurant || !walkInTableId) return;
    setBusy("walk-in");
    setError("");
    setNotice("");
    setWalkInQr("");
    let created = false;
    try {
      const result = await api.createDiningWalkIn({
        restaurantName: selectedRestaurant.name,
        tableId: walkInTableId,
        startsAt: localInstant(walkInDate, walkInTimeText),
        durationMinutes: 90,
        partySize: walkInParty,
        guestName: walkInName,
        guestEmail: walkInEmail,
        guestPhone: walkInPhone,
      });
      setWalkInQr(result.qrToken);
      setReservation(result.reservation);
      setReference(result.reservation.reservation_code);
      setNotice(`${result.reservation.reservation_code} confirmed for table ${result.reservation.table_number}.`);
      setWalkInName("");
      setWalkInPhone("");
      setWalkInEmail("");
      created = true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create walk-in reservation.");
    } finally {
      setBusy("");
    }
    if (created && selectedRestaurant) {
      try {
        const overview = await api.getAdminDiningOverview(selectedRestaurant._id);
        setReservations(overview.reservations);
        setOrders(overview.orders);
      } catch (cause) {
        setError(cause instanceof Error
          ? `Walk-in reservation was confirmed, but the list could not refresh: ${cause.message}`
          : "Walk-in reservation was confirmed, but the list could not refresh.");
      }
    }
  }

  const hotelName = reservation
    ? hotels.find((hotel) => hotel.id === reservation.hotel_id)?.name || reservation.hotel_id
    : "";

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p>
          <h1 className="mt-1 text-xl font-bold">Restaurant front desk</h1>
          <p className="mt-1 text-xs text-muted">Manage walk-ins and website bookings, scan passes, record check-in and checkout, and process guest orders.</p>
        </div>
        <Button type="button" variant="outline" disabled={!restaurantId || Boolean(busy)} onClick={() => setRefreshVersion((version) => version + 1)}>
          Refresh
        </Button>
      </header>

      {restaurants.length > 1 && (
        <label className="block max-w-md text-[10px] font-semibold text-muted">
          RESTAURANT
          <select
            value={restaurantId}
            onChange={(event) => {
              setRestaurantId(event.target.value);
              setReservation(null);
              setReference("");
              setOrderCart({});
              setWalkInTableId("");
              setWalkInQr("");
            }}
            className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink"
          >
            {restaurants.map((item) => (
              <option key={item._id} value={item._id}>{item.name} · {item.hotelId}</option>
            ))}
          </select>
        </label>
      )}
      {!restaurants.length && !loading && (
        <Surface className="p-5 text-sm text-muted">No restaurants are available for your assigned property.</Surface>
      )}
      {loading && <Surface className="p-5 text-sm text-muted">Loading restaurant access…</Surface>}
      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-mint p-3 text-xs text-forest">{notice}</p>}

      {restaurantId && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div className="space-y-5">
            <Surface className="p-5">
              <h2 className="text-sm font-semibold">Find a reservation</h2>
              <p className="mt-1 text-[10px] text-muted">Use the booking reference or reservation ID shown in the guest&apos;s confirmation.</p>
              <form onSubmit={(event) => void lookupReservation(event)} className="mt-3 flex gap-2">
                <input
                  required
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Reservation code or ID"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-xs"
                />
                <Button type="submit" loading={busy === "lookup"} disabled={!reference.trim()}>Find</Button>
              </form>
            </Surface>

            <Surface className="p-5">
              <h2 className="text-sm font-semibold">Create a walk-in reservation</h2>
              <p className="mt-1 text-[10px] text-muted">Choose an available table, then show or print the guest&apos;s QR pass.</p>
              <form onSubmit={(event) => void createWalkIn(event)} className="mt-3 space-y-2.5">
                <fieldset disabled={!canEdit || Boolean(busy)} className="space-y-2.5 disabled:opacity-60">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-medium">Date
                      <input required type="date" min={today} value={walkInDate} onChange={(event) => setWalkInDate(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" />
                    </label>
                    <label className="text-[10px] font-medium">Time
                      <input required type="time" value={walkInTimeText} onChange={(event) => setWalkInTimeText(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-medium">Party size
                      <select value={walkInParty} onChange={(event) => setWalkInParty(Number(event.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs">
                        {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                      </select>
                    </label>
                    <label className="text-[10px] font-medium">Available table
                      <select required value={walkInTableId} onChange={(event) => setWalkInTableId(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs">
                        <option value="">Select</option>
                        {walkInAvailable.map((table) => <option key={table.id} value={table.id}>{table.table_number} · {table.capacity} seats</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="block text-[10px] font-medium">Guest name
                    <input required value={walkInName} onChange={(event) => setWalkInName(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-medium">Phone
                      <input required type="tel" value={walkInPhone} onChange={(event) => setWalkInPhone(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" />
                    </label>
                    <label className="text-[10px] font-medium">Email (optional)
                      <input type="email" value={walkInEmail} onChange={(event) => setWalkInEmail(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" />
                    </label>
                  </div>
                  <Button type="submit" variant="outline" className="w-full" loading={busy === "walk-in"} disabled={!walkInTableId}>
                    Confirm walk-in
                  </Button>
                </fieldset>
              </form>
              {walkInQr && (
                <div className="mt-4 rounded-lg border border-line p-4 text-center">
                  <p className="mb-3 text-[10px] font-semibold text-forest">Guest check-in QR pass</p>
                  <div className="inline-flex bg-white p-2"><QRCodeSVG value={walkInQr} size={180} level="Q" includeMargin /></div>
                  <button type="button" onClick={() => window.print()} className="mt-3 block w-full text-[10px] font-semibold text-forest underline">Print QR pass</button>
                </div>
              )}
            </Surface>

            <Surface className="p-5">
              <h2 className="text-sm font-semibold">Scan guest QR pass</h2>
              <p className="mt-1 text-[10px] text-muted">Scanning a valid reservation pass records the check-in time.</p>
              <div className="mt-3">
                <RestaurantQrCamera disabled={!canEdit || Boolean(busy)} onScan={(token) => void scanReservation(token)} />
              </div>
            </Surface>
          </div>

          <Surface className="p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Reservation details</h2>
                <p className="mt-1 text-[10px] text-muted">{reservations.length} reservations for this restaurant</p>
              </div>
              <span className="text-[10px] text-muted">Updates every 15 seconds</span>
            </div>

            {reservation ? (
              <div className="mt-4 rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold">{reservation.guest_name}</p>
                    <p className="mt-1 text-[10px] text-muted">{reservation.guest_email || "No email"} · {reservation.guest_phone}</p>
                  </div>
                  <span className="rounded-full bg-mist px-2.5 py-1 text-[9px] font-bold">{reservation.status.replaceAll("_", " ")}</span>
                </div>
                <dl className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                  <div><dt className="text-[9px] font-bold tracking-wider text-muted">HOTEL</dt><dd className="mt-1 text-xs font-semibold">{hotelName}</dd></div>
                  <div><dt className="text-[9px] font-bold tracking-wider text-muted">RESTAURANT</dt><dd className="mt-1 text-xs font-semibold">{reservation.restaurant_name}</dd></div>
                  <div><dt className="text-[9px] font-bold tracking-wider text-muted">TABLE / PARTY</dt><dd className="mt-1 text-xs font-semibold">{reservation.table_number} · {reservation.capacity} seats · {reservation.shape.toLowerCase()} · {reservation.party_size} guests</dd></div>
                  <div><dt className="text-[9px] font-bold tracking-wider text-muted">RESERVATION</dt><dd className="mt-1 break-all text-xs font-semibold">{reservation.reservation_code}</dd></div>
                  <div><dt className="text-[9px] font-bold tracking-wider text-muted">GUEST TYPE</dt><dd className="mt-1 text-xs font-semibold">{reservation.guest_type === "INTERNAL" ? "Hotel guest" : "Outside guest"}</dd></div>
                  {reservation.room_booking_id && <div><dt className="text-[9px] font-bold tracking-wider text-muted">ROOM BOOKING</dt><dd className="mt-1 break-all text-xs font-semibold">{reservation.room_booking_id}</dd></div>}
                  <div className="sm:col-span-2"><dt className="text-[9px] font-bold tracking-wider text-muted">BOOKING TIME</dt><dd className="mt-1 text-xs font-semibold">{formatDateTime(reservation.starts_at)} – {formatDateTime(reservation.ends_at)}</dd></div>
                  {reservation.checked_in_at && <div><dt className="text-[9px] font-bold tracking-wider text-muted">CHECKED IN</dt><dd className="mt-1 text-xs font-semibold">{formatDateTime(reservation.checked_in_at)}</dd></div>}
                  {reservation.checked_out_at && <div><dt className="text-[9px] font-bold tracking-wider text-muted">CHECKED OUT</dt><dd className="mt-1 text-xs font-semibold">{formatDateTime(reservation.checked_out_at)}</dd></div>}
                </dl>
                {reservation.status === "CONFIRMED" && (
                  <Button type="button" className="mt-4 w-full" loading={busy === "check-in"} disabled={!canEdit} onClick={() => void updateCheckIn("check-in")}>
                    Check in guest
                  </Button>
                )}
                {reservation.status === "CHECKED_IN" && (
                  <div className="mt-4 space-y-4">
                    <Button type="button" className="w-full" loading={busy === "check-out"} disabled={!canEdit} onClick={() => void updateCheckIn("check-out")}>
                      Check out guest
                    </Button>
                    {reservationRestaurant?.menuItems.some((item) => item.isAvailable && item._id) && (
                      <div className="border-t border-line pt-4">
                        <h3 className="text-xs font-semibold">Create a guest order</h3>
                        <div className="mt-2 space-y-2">
                          {reservationRestaurant.menuItems.filter((item) => item.isAvailable && item._id).map((item) => (
                            <label key={item._id} className="flex items-center justify-between gap-2 text-[10px]">
                              <span>{item.name} · ₹{item.price.toLocaleString("en-IN")}</span>
                              <input
                                type="number"
                                min={0}
                                max={20}
                                value={orderCart[item._id!] || 0}
                                onChange={(event) => setOrderCart((current) => ({ ...current, [item._id!]: Number(event.target.value) }))}
                                className="h-8 w-16 rounded border border-line px-2 text-xs"
                              />
                            </label>
                          ))}
                        </div>
                        <Button type="button" variant="outline" className="mt-3 w-full" loading={busy === "order"} disabled={!canEdit || !Object.values(orderCart).some((quantity) => quantity > 0)} onClick={() => void createStaffOrder()}>
                          Create order
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-4 rounded-lg bg-mist p-4 text-xs text-muted">Search for a guest reservation or select one from the list.</p>
            )}

            <div className="mt-4 max-h-[360px] space-y-2 overflow-auto border-t border-line pt-4">
              {reservations.length ? reservations.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setReservation(item); setReference(item.reservation_code); setOrderCart({}); setError(""); }}
                  className={`w-full rounded-lg border p-3 text-left transition ${reservation?.id === item.id ? "border-forest bg-mint/30" : "border-line hover:border-forest/50"}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <strong className="text-[11px]">{item.guest_name} · Table {item.table_number}</strong>
                    <span className="rounded-full bg-mist px-2 py-1 text-[8px] font-bold">{item.status.replaceAll("_", " ")}</span>
                  </span>
                  <span className="mt-1 block text-[9px] text-muted">{item.reservation_code} · {formatDateTime(item.starts_at)} · {item.party_size} guests</span>
                </button>
              )) : <p className="py-4 text-center text-[10px] text-muted">No reservations found for this restaurant.</p>}
            </div>
          </Surface>
          <Surface className="p-5 xl:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Kitchen order queue</h2>
                <p className="mt-1 text-[10px] text-muted">Orders remain out of the kitchen queue until payment is confirmed.</p>
              </div>
              <span className="text-[10px] text-muted">{orders.length} orders</span>
            </div>
            <div className="mt-3 space-y-2">
              {orders.length ? orders.map((order) => (
                <article key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3">
                  <div>
                    <p className="text-[11px] font-semibold">{order.order_code} · {order.status.replaceAll("_", " ")}</p>
                    <p className="mt-1 text-[9px] text-muted">{order.items.map((item) => `${item.quantity}× ${item.name}`).join(" · ")} · ₹{Number(order.total).toLocaleString("en-IN")}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {order.status === "PENDING_PAYMENT" && (
                      <Link href={`/booking/payment?restaurantOrder=${encodeURIComponent(order.id)}`} className="rounded-lg border border-forest px-3 py-1.5 text-[9px] font-semibold text-forest">
                        Collect payment
                      </Link>
                    )}
                    {orderActions(order.status).map((status) => (
                      <Button key={status} type="button" variant="outline" className="min-h-8 px-3 text-[9px]" loading={busy === order.id} disabled={!canEdit} onClick={() => void advanceOrder(order, status)}>
                        {status === "REJECTED" ? "Reject" : status.replaceAll("_", " ")}
                      </Button>
                    ))}
                  </div>
                </article>
              )) : <p className="py-5 text-center text-[10px] text-muted">No orders have been placed.</p>}
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
}
