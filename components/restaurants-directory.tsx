"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HotelRestaurants } from "@/components/hotel-restaurants";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Surface } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";

export function RestaurantsDirectory({ initialHotelId = "" }: { initialHotelId?: string }) {
  const router = useRouter();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotelId, setSelectedHotelId] = useState(initialHotelId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preferredFulfillment, setPreferredFulfillment] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");

  useEffect(() => {
    let active = true;
    api.getHotels()
      .then((rows) => {
        if (active) {
          setHotels(rows);
          setSelectedHotelId((current) => {
            if (current && rows.some((hotel) => hotel.id === current)) return current;
            if (initialHotelId && rows.some((hotel) => hotel.id === initialHotelId)) return initialHotelId;
            return "";
          });
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load hotels.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setSelectedHotelId(initialHotelId);
  }, [initialHotelId]);

  const selectedHotel = hotels.find((hotel) => hotel.id === selectedHotelId);

  function chooseHotel(hotelId: string) {
    setSelectedHotelId(hotelId);
    const url = hotelId ? `/restaurants?hotel=${encodeURIComponent(hotelId)}` : "/restaurants";
    router.replace(url, { scroll: false });
  }

  function chooseDiningMode(mode: "DINE_IN" | "TAKEAWAY" | "TABLE") {
    if (mode !== "TABLE") setPreferredFulfillment(mode);
    const targetId = mode === "TABLE" ? "table-reservations" : "order-options";
    const target = document.getElementById(targetId) || document.getElementById("restaurants");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      <SiteHeader active="restaurants" />
      <main className="min-h-[65vh] bg-[#f7f9f8] px-4 py-7 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-[1200px]">
          <section
            className="relative isolate overflow-hidden rounded-[24px] bg-[#163a32] bg-cover bg-center px-6 py-8 text-white shadow-xl sm:px-10 sm:py-10 lg:px-12"
            style={{
              backgroundImage: "linear-gradient(90deg, rgba(14, 36, 29, .97) 0%, rgba(14, 36, 29, .88) 52%, rgba(14, 36, 29, .3) 100%), url('https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=1600&q=85')",
            }}
          >
            <div className="relative max-w-[720px]">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[1.5px] text-white/90">
                <span aria-hidden="true">✦</span> StayEase food &amp; dining
              </span>
              <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-[-1.5px] sm:text-5xl">
                Good food makes<br className="hidden sm:block" /> a great stay.
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-white/80 sm:text-base">
                Explore restaurants across every StayEase hotel, preview their signature dishes, and book a table in the animated dining room.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <a href="#restaurants" className="inline-flex min-h-11 items-center justify-center rounded-full bg-white px-5 text-xs font-bold text-[#193c32] transition hover:bg-[#f0f4f1]">
                  Explore all restaurants <span className="ml-2" aria-hidden="true">↓</span>
                </a>
                <a href="/dining" className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/30 px-5 text-xs font-semibold text-white transition hover:bg-white/10">
                  My dining &amp; orders
                </a>
                <a href="/restaurants/reservations" className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/30 px-5 text-xs font-semibold text-white transition hover:bg-white/10">
                  My Tables
                </a>
              </div>
            </div>
          </section>

          <section className="relative z-10 -mt-5 grid gap-3 sm:grid-cols-3 sm:px-5" aria-label="Dining options">
            <button type="button" onClick={() => chooseDiningMode("TAKEAWAY")} className="flex min-h-[88px] items-center gap-3 rounded-xl border border-line bg-white p-4 text-left shadow-lg transition hover:-translate-y-0.5 hover:border-forest">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff1e9] text-2xl" aria-hidden="true">🥡</span>
              <span className="min-w-0 flex-1"><strong className="block text-sm">Order takeaway</strong><span className="mt-1 block text-[10px] text-muted">Pick your favourites and order ahead</span></span>
              <span className="text-lg text-forest" aria-hidden="true">›</span>
            </button>
            <button type="button" onClick={() => chooseDiningMode("DINE_IN")} className="flex min-h-[88px] items-center gap-3 rounded-xl border border-line bg-white p-4 text-left shadow-lg transition hover:-translate-y-0.5 hover:border-forest">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#eef7f2] text-2xl" aria-hidden="true">🍽️</span>
              <span className="min-w-0 flex-1"><strong className="block text-sm">Dine at the hotel</strong><span className="mt-1 block text-[10px] text-muted">Enjoy a meal at your property</span></span>
              <span className="text-lg text-forest" aria-hidden="true">›</span>
            </button>
            <button type="button" onClick={() => chooseDiningMode("TABLE")} className="flex min-h-[88px] items-center gap-3 rounded-xl border border-line bg-white p-4 text-left shadow-lg transition hover:-translate-y-0.5 hover:border-forest">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f2effa] text-2xl" aria-hidden="true">🥂</span>
              <span className="min-w-0 flex-1"><strong className="block text-sm">Book a table</strong><span className="mt-1 block text-[10px] text-muted">Request a table for your next meal</span></span>
              <span className="text-lg text-forest" aria-hidden="true">›</span>
            </button>
          </section>

          <section id="restaurant-list" className="mt-10 scroll-mt-24">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="mb-2 text-[10px] font-bold tracking-[1.4px] text-forest">ALL STAYEASE DINING</p>
                <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">Find your next table</h2>
                <p className="mt-2 text-sm text-muted">Browse restaurant cards from every hotel, or filter to one property.</p>
              </div>
              <label className="block w-full text-[10px] font-semibold text-muted sm:w-[320px]">
                FILTER BY HOTEL
                <select
                  value={selectedHotelId}
                  onChange={(event) => chooseHotel(event.target.value)}
                  disabled={loading}
                  className="mt-1.5 h-11 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink shadow-sm disabled:bg-mist"
                >
                  <option value="">{loading ? "Loading hotels…" : "All hotels"}</option>
                  {hotels.map((hotel) => (
                    <option key={hotel.id} value={hotel.id}>{hotel.name} · {hotel.city}</option>
                  ))}
                </select>
              </label>
            </div>
            {error && <p role="alert" className="mt-3 rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
          </section>

          {!loading && (
            <div className="mt-5">
              <HotelRestaurants
                hotelId={selectedHotel?.id || "all"}
                hotelNames={Object.fromEntries(hotels.map((hotel) => [hotel.id, hotel.name]))}
                preferredFulfillment={preferredFulfillment}
              />
            </div>
          )}
          {loading && <Surface className="mt-5 p-5 text-sm text-muted">Finding hotel kitchens…</Surface>}
          {!loading && !error && !selectedHotel && !hotels.length && (
            <Surface className="mt-5 p-5 text-sm text-muted">No hotels are currently available.</Surface>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
