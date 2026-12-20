"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, Surface } from "@/components/ui";
import { RestaurantFloorPlan } from "@/components/restaurant-floor-plan";
import { api, type DiningFloorPlan, type DiningTable, type Restaurant, type UserBooking, type UserSession } from "@/lib/api-client";

function localDateTimeValue(date: string, time: string) {
  const parsed = new Date(`${date}T${time}:00`);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "";
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function defaultTime() {
  const now = new Date();
  now.setMinutes(now.getMinutes() + 75);
  now.setMinutes(Math.ceil(now.getMinutes() / 30) * 30, 0, 0);
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export default function ReserveRestaurantTablePage() {
  const router = useRouter();
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [floorPlan, setFloorPlan] = useState<DiningFloorPlan | null>(null);
  const [stays, setStays] = useState<UserBooking[]>([]);
  const [guestType, setGuestType] = useState<"INTERNAL" | "EXTERNAL">("EXTERNAL");
  const [roomBookingId, setRoomBookingId] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingTables, setLoadingTables] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [floorPlanError, setFloorPlanError] = useState("");
  const [notice, setNotice] = useState("");
  const [today, setToday] = useState("");

  useEffect(() => {
    const now = new Date();
    const currentUser = api.getUser();
    setUser(currentUser);
    setDate(localDateKey(now));
    setToday(localDateKey(now));
    setTime(defaultTime());
    setGuestName(currentUser?.name || "");
    setGuestEmail(currentUser?.email || "");
    setGuestPhone(currentUser?.phone || "");

    const restaurantId = new URLSearchParams(window.location.search).get("restaurantId") || "";
    if (!restaurantId) {
      setError("Choose a restaurant before reserving a table.");
      setLoading(false);
      return;
    }

    let active = true;
    Promise.all([
      api.getRestaurantById(restaurantId),
      currentUser?.role === "CUSTOMER" ? api.getMyBookings() : Promise.resolve({ bookings: [], total: 0 }),
    ]).then(([restaurantRecord, bookingResult]) => {
      if (!active) return;
      setRestaurant(restaurantRecord);
      const eligibleStays = bookingResult.bookings.filter((booking) =>
        booking.hotel_id === restaurantRecord.hotelId &&
        ["CONFIRMED", "CHECKED_IN"].includes(booking.status),
      );
      setStays(eligibleStays);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load this restaurant.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const startsAt = useMemo(() => localDateTimeValue(date, time), [date, time]);

  useEffect(() => {
    if (!restaurant) return;
    let active = true;
    setFloorPlan(null);
    setFloorPlanError("");
    api.getDiningFloorPlan(restaurant._id)
      .then((plan) => { if (active) setFloorPlan(plan); })
      .catch((cause: unknown) => { if (active) setFloorPlanError(cause instanceof Error ? cause.message : "Could not load the restaurant floor plan."); });
    return () => { active = false; };
  }, [restaurant]);

  useEffect(() => {
    if (!restaurant || !startsAt || !partySize || user?.role !== "CUSTOMER") return;
    let active = true;
    setLoadingTables(true);
    setError("");
    setSelectedTableId("");
    let inFlight = false;
    let availabilityUnavailable = false;
    const refreshAvailability = async () => {
      if (!active || availabilityUnavailable || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const rows = await api.getDiningTables(restaurant._id, startsAt, 90, partySize);
        if (!active) return;
        setTables(rows);
        setLoadingTables(false);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load table availability.");
          setLoadingTables(false);
        }
        availabilityUnavailable = true;
      } finally {
        inFlight = false;
      }
    };
    const retryAvailability = () => {
      availabilityUnavailable = false;
      void refreshAvailability();
    };
    void refreshAvailability();
    const interval = window.setInterval(() => void refreshAvailability(), 3000);
    window.addEventListener("focus", retryAvailability);
    window.addEventListener("online", retryAvailability);
    document.addEventListener("visibilitychange", retryAvailability);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", retryAvailability);
      window.removeEventListener("online", retryAvailability);
      document.removeEventListener("visibilitychange", retryAvailability);
    };
  }, [restaurant, startsAt, partySize, user]);

  useEffect(() => {
    if (!selectedTableId || loadingTables) return;
    const selected = tables.find((table) => table.id === selectedTableId);
    if (selected?.available === false) {
      setSelectedTableId("");
      setNotice("That table was just reserved. Please choose another available table.");
    }
  }, [tables, selectedTableId, loadingTables]);

  async function submitReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurant || !selectedTableId || !startsAt) return;
    if (!tables.some((table) => table.id === selectedTableId && table.available)) {
      setSelectedTableId("");
      setError("That table is no longer available for this time. Please choose another table.");
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const result = await api.createDiningReservation({
        restaurantName: restaurant.name,
        tableId: selectedTableId,
        startsAt,
        durationMinutes: 90,
        partySize,
        guestName,
        guestEmail,
        guestPhone,
        ...(guestType === "INTERNAL" ? { roomBookingId } : {}),
      });
      router.push(`/restaurants/reservations/${encodeURIComponent(result.reservation.id)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm your table.");
      setSubmitting(false);
    }
  }

  const availableCount = tables.filter((table) => table.available).length;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] max-w-[1080px] px-5 py-9">
        <Link href="/restaurants" className="text-xs font-semibold text-forest underline">← Restaurants</Link>
        <div className="mt-4">
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">DINE-IN RESERVATION</p>
          <h1 className="mt-2 text-2xl font-semibold">Choose your table</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Select a time, party size, and an available table on the restaurant plan. Your reservation is confirmed as soon as the table is secured.
          </p>
        </div>

        {loading && <Surface className="mt-6 p-5 text-sm text-muted">Loading restaurant…</Surface>}
        {!loading && error && !restaurant && <p role="alert" className="mt-6 rounded-lg bg-blush p-4 text-sm text-red-800">{error}</p>}
        {!loading && restaurant && !user && (
          <Surface className="mt-6 p-6 text-center">
            <h2 className="text-base font-semibold">Sign in to reserve a table</h2>
            <p className="mt-2 text-xs text-muted">A StayEase account is required to manage your reservation and access its QR pass.</p>
            <Link href={`/auth/login?returnUrl=${encodeURIComponent(`/restaurants/reserve?restaurantId=${restaurant._id}`)}`} className="mt-4 inline-flex rounded-lg bg-forest px-5 py-2.5 text-xs font-semibold text-white">Sign in</Link>
          </Surface>
        )}
        {!loading && restaurant && user?.role !== "CUSTOMER" && (
          <Surface className="mt-6 p-5 text-sm text-muted">Table reservations are available from a customer account. Staff can create walk-ins in the restaurant dining admin workspace.</Surface>
        )}

        {!loading && restaurant && user?.role === "CUSTOMER" && (
          <form onSubmit={(event) => void submitReservation(event)} className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
            <Surface className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{restaurant.name}</h2>
                  <p className="mt-1 text-xs text-muted">{restaurant.cuisine.join(" · ") || restaurant.address}</p>
                </div>
                <span className="rounded-full bg-mint px-3 py-1 text-[10px] font-semibold text-forest">{availableCount} tables available</span>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <label className="text-[10px] font-semibold text-muted">DATE
                  <input type="date" required min={today} value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                </label>
                <label className="text-[10px] font-semibold text-muted">TIME
                  <input type="time" required value={time} onChange={(event) => setTime(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                </label>
                <label className="text-[10px] font-semibold text-muted">GUESTS
                  <select value={partySize} onChange={(event) => setPartySize(Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">
                    {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "guest" : "guests"}</option>)}
                  </select>
                </label>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold">Restaurant table plan</h3>
                <div className="flex gap-3 text-[9px] text-muted"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-forest" />Available</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-gray-300" />Unavailable</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />Selected</span></div>
              </div>
              {floorPlan ? (
                <RestaurantFloorPlan
                  plan={floorPlan}
                  tables={tables}
                  selectedTableId={selectedTableId}
                  onSelectTable={(tableId) => { setSelectedTableId(tableId); setError(""); setNotice(""); }}
                />
              ) : (
                <div role={floorPlanError ? "alert" : undefined} className={`mt-3 grid h-[360px] place-items-center rounded-xl border p-5 text-center text-xs ${floorPlanError ? "border-red-200 bg-red-50 text-red-800" : "border-line bg-mist text-muted"}`}>
                  {floorPlanError || "Loading the restaurant layout…"}
                </div>
              )}
              {floorPlan && (
                <p className="mt-2 text-[9px] text-muted">The animated route shows the full walking area from the entrance to the exit, with people moving in both directions. It stays the same when you select a table.</p>
              )}
              {floorPlan && tables.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2 text-[9px] text-muted">
                  <span className="rounded-full bg-amber-100 px-2 py-1">Chairs show each table&apos;s seat count</span>
                  <span className="rounded-full bg-mint px-2 py-1">Moving guests help you picture the room</span>
                </div>
              )}
              {!loadingTables && tables.length === 0 && (
                <p className="mt-2 rounded-lg bg-white/80 p-2 text-center text-xs text-muted">No tables are configured or available for this time. Try another date or ask the hotel to set up its dining plan.</p>
              )}
              {loadingTables && <div className="mt-2 rounded-lg bg-white/80 p-2 text-center text-xs text-muted">Checking table availability…</div>}
            </Surface>

            <Surface className="h-fit p-5">
              <h2 className="text-sm font-semibold">Guest details</h2>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { setGuestType("INTERNAL"); setRoomBookingId(stays[0]?.id || ""); }} disabled={!stays.length} className={`rounded-lg border p-2 text-[10px] font-semibold ${guestType === "INTERNAL" ? "border-forest bg-mint text-forest" : "border-line text-muted"} disabled:opacity-40`}>Hotel guest</button>
                <button type="button" onClick={() => { setGuestType("EXTERNAL"); setRoomBookingId(""); }} className={`rounded-lg border p-2 text-[10px] font-semibold ${guestType === "EXTERNAL" ? "border-forest bg-mint text-forest" : "border-line text-muted"}`}>Outside guest</button>
              </div>
              {guestType === "INTERNAL" && (
                <label className="mt-3 block text-[10px] font-medium">Active room reservation
                  <select required value={roomBookingId} onChange={(event) => setRoomBookingId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs">
                    {stays.map((stay) => <option key={stay.id} value={stay.id}>{stay.booking_code} · {stay.check_in_date.slice(0, 10)} to {stay.check_out_date.slice(0, 10)}</option>)}
                  </select>
                  {!stays.length && <span className="mt-1 block text-[9px] text-red-700">No active stay at this hotel was found.</span>}
                </label>
              )}
              <label className="mt-3 block text-[10px] font-medium">Guest name
                <input required value={guestName} onChange={(event) => setGuestName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs" />
              </label>
              <label className="mt-3 block text-[10px] font-medium">Email
                <input type="email" value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs" />
              </label>
              <label className="mt-3 block text-[10px] font-medium">Contact phone
                <input required type="tel" value={guestPhone} onChange={(event) => setGuestPhone(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs" />
              </label>
              <div className="mt-4 rounded-lg bg-mist p-3 text-[10px] leading-5 text-muted">
                Your booking is confirmed immediately once the table is locked. The QR pass is valid for this reservation and can only be checked in once by restaurant staff.
              </div>
              {error && <p role="alert" className="mt-3 rounded-lg bg-blush p-3 text-[10px] text-red-800">{error}</p>}
              {notice && <p role="status" className="mt-3 text-[10px] text-forest">{notice}</p>}
              <Button type="submit" className="mt-4 w-full" loading={submitting} disabled={!selectedTableId || !tables.some((table) => table.id === selectedTableId && table.available) || (guestType === "INTERNAL" && !roomBookingId)}>
                Confirm table reservation
              </Button>
            </Surface>
          </form>
        )}
      </main>
      <SiteFooter />
      {submitting && (
        <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-[100] grid place-items-center bg-[#10251f]/95 p-6 text-white">
          <div className="flex items-center gap-4 rounded-xl border border-white/15 bg-[#18352c] p-6 shadow-2xl">
            <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            <div>
              <p className="text-sm font-semibold">Confirming your table</p>
              <p className="mt-1 text-xs text-white/75">Securing your reservation and preparing your QR pass…</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
