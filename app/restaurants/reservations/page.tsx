"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Surface } from "@/components/ui";
import { api, type DiningReservation } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";

export default function MyDiningReservationsPage() {
  const [reservations, setReservations] = useState<DiningReservation[]>([]);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hotelError, setHotelError] = useState("");

  useEffect(() => {
    api.getMyDiningReservations()
      .then(setReservations)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load dining reservations."))
      .finally(() => setLoading(false));
    api.getHotels()
      .then(setHotels)
      .catch((cause: unknown) => setHotelError(cause instanceof Error ? cause.message : "Could not load hotel details."));
  }, []);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] max-w-[900px] px-5 py-9">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[1.4px] text-forest">YOUR STAYEASE ACCOUNT</p>
            <h1 className="mt-2 text-2xl font-semibold">My Tables</h1>
            <p className="mt-2 text-xs text-muted">View your restaurant bookings, table details, and check-in QR passes.</p>
          </div>
          <Link href="/restaurants" className="text-xs font-semibold text-forest underline">Find a restaurant</Link>
        </div>
        {loading && <Surface className="mt-5 p-5 text-sm text-muted">Loading reservations…</Surface>}
        {error && <p role="alert" className="mt-5 rounded-lg bg-blush p-4 text-xs text-red-800">{error}</p>}
        {hotelError && <p role="alert" className="mt-3 rounded-lg bg-blush p-4 text-xs text-red-800">{hotelError}</p>}
        {!loading && !error && !reservations.length && <Surface className="mt-5 p-6 text-center text-sm text-muted">You have no restaurant table reservations yet.</Surface>}
        <div className="mt-5 space-y-3">
          {reservations.map((reservation) => (
            <Surface key={reservation.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <span className="text-[9px] font-bold tracking-wider text-forest">{reservation.guest_type === "INTERNAL" ? "HOTEL GUEST" : "OUTSIDE GUEST"}</span>
                <h2 className="mt-1 text-sm font-semibold">{reservation.restaurant_name} · Table {reservation.table_number}</h2>
                <p className="mt-1 text-[10px] text-muted">
                  {hotels.find((hotel) => hotel.id === reservation.hotel_id)?.name || reservation.hotel_id}
                  {" · "}{new Date(reservation.starts_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                  {" · "}{reservation.party_size} guests · {reservation.reservation_code}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${reservation.status === "CHECKED_IN" ? "bg-mint text-forest" : "bg-butter text-charcoal"}`}>{reservation.status.replaceAll("_", " ")}</span>
                <Link href={`/restaurants/reservations/${encodeURIComponent(reservation.id)}`} className="text-xs font-semibold text-forest underline">View table details &amp; QR pass</Link>
              </div>
            </Surface>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
