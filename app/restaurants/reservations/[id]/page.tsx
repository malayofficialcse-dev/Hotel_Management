"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, Surface } from "@/components/ui";
import { api, type DiningOrder, type DiningReservation, type Restaurant } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";

const money = (value: number) => `₹${value.toLocaleString("en-IN")}`;
const formatDateTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default function DiningReservationDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const reservationId = params.id;
  const [reservation, setReservation] = useState<DiningReservation | null>(null);
  const [qrToken, setQrToken] = useState("");
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [hotelError, setHotelError] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [orders, setOrders] = useState<DiningOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [paidOrder, setPaidOrder] = useState("");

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
    if (!reservation || reservation.status !== "CHECKED_IN" || !restaurant) return;
    let active = true;
    api.getMyDiningOrders()
      .then((rows) => { if (active) setOrders(rows.filter((order) => order.reservation_id === reservation.id)); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load your restaurant orders."); });
    return () => { active = false; };
  }, [reservation, restaurant]);

  useEffect(() => {
    if (!reservationId || reservation?.status === "COMPLETED" || reservation?.status === "CANCELLED") return;
    const timer = window.setInterval(() => {
      void loadReservation().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not refresh this restaurant reservation.");
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [reservationId, reservation?.status]);

  const total = useMemo(() => {
    if (!restaurant) return 0;
    return restaurant.menuItems.reduce((sum, item) => {
      const quantity = cart[item._id || ""] || 0;
      return sum + (item.isAvailable ? item.price * quantity : 0);
    }, 0);
  }, [cart, restaurant]);

  async function submitOrder() {
    if (!reservation || !Object.keys(cart).length) return;
    setPlacing(true);
    setError("");
    try {
      const order = await api.createDiningOrder(
        reservation.id,
        Object.entries(cart).filter(([, quantity]) => quantity > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
      );
      router.push(`/booking/payment?restaurantOrder=${encodeURIComponent(order.id)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not place your order.");
    } finally {
      setPlacing(false);
    }
  }

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] max-w-[1080px] px-5 py-9">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT RESERVATION</p>
            <h1 className="mt-2 text-2xl font-semibold">Your table booking</h1>
          </div>
          <Link href="/restaurants/reservations" className="inline-flex min-h-10 items-center rounded-lg border border-forest px-4 text-xs font-semibold text-forest">My Tables</Link>
        </div>

        {!loading && error && <p role="alert" className="mt-5 rounded-lg bg-blush p-4 text-sm text-red-800">{error}</p>}
        {!loading && reservation && (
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
                {paidOrder && <p role="status" className="mt-4 rounded-lg bg-mint p-3 text-xs font-semibold text-forest">Payment complete for order {paidOrder}.</p>}
              </Surface>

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
                    <div><h2 className="text-base font-semibold">Order from the menu</h2><p className="mt-1 text-xs text-muted">Your order is checked against the live restaurant menu and paid through StayEase checkout.</p></div>
                    <span className="text-xs font-semibold text-forest">{money(total)}</span>
                  </div>
                  {restaurant?.menuItems?.length ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      {restaurant.menuItems.filter((item): item is typeof item & { _id: string } => item.isAvailable && Boolean(item._id)).map((item) => (
                        <article key={item._id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
                          <div className="min-w-0"><h3 className="text-xs font-semibold">{item.name}</h3><p className="mt-1 text-[10px] text-muted">{item.category} · {money(item.price)}</p></div>
                          <div className="flex items-center gap-2">
                            <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => setCart((current) => ({ ...current, [item._id!]: Math.max(0, (current[item._id!] || 0) - 1) }))} className="h-7 w-7 rounded-full border border-line text-sm">−</button>
                            <span className="w-4 text-center text-xs">{cart[item._id] || 0}</span>
                            <button type="button" aria-label={`Add one ${item.name}`} onClick={() => setCart((current) => ({ ...current, [item._id!]: (current[item._id!] || 0) + 1 }))} className="h-7 w-7 rounded-full border border-forest text-sm text-forest">+</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : <p className="mt-4 text-xs text-muted">This restaurant has no available menu items.</p>}
                  {orders.length > 0 && (
                    <div className="mt-5 border-t border-line pt-4">
                      <h3 className="text-xs font-semibold">Recent order status</h3>
                      <div className="mt-2 space-y-2">{orders.map((order) => <p key={order.id} className="flex justify-between gap-2 text-[10px]"><span>{order.order_code}</span><strong>{order.status.replaceAll("_", " ")}</strong></p>)}</div>
                    </div>
                  )}
                  <Button type="button" onClick={() => void submitOrder()} disabled={!Object.values(cart).some(Boolean)} loading={placing} className="mt-4 w-full">Continue to payment · {money(total)}</Button>
                </Surface>
              ) : (
                <Surface className="p-5">
                  <h2 className="text-sm font-semibold">What happens next?</h2>
                  <p className="mt-2 text-xs leading-5 text-muted">Show your QR pass to restaurant staff when you arrive. Once staff checks you in, the menu and order checkout will unlock here.</p>
                </Surface>
              )}
            </div>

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
          </div>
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
