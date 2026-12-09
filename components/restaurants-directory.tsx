"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HotelRestaurants } from "@/components/hotel-restaurants";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { PageHeading, Surface } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";

export function RestaurantsDirectory({ initialHotelId = "" }: { initialHotelId?: string }) {
  const router = useRouter();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotelId, setSelectedHotelId] = useState(initialHotelId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.getHotels()
      .then((rows) => {
        if (active) setHotels(rows);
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

  return (
    <>
      <SiteHeader active="restaurants" />
      <main className="mx-auto min-h-[65vh] max-w-[1200px] px-4 py-10 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageHeading
            eyebrow="FOOD & DINING"
            title="Restaurants"
            description="Explore hotel menus, place food orders, request a table, and share a review."
          />
          <a href="/dining" className="text-xs font-semibold text-forest underline">My Dining &amp; orders</a>
        </div>

        <Surface className="mt-6 p-5">
          <label className="block max-w-xl text-xs font-medium">
            Choose a hotel to explore its restaurants
            <select
              value={selectedHotelId}
              onChange={(event) => chooseHotel(event.target.value)}
              disabled={loading}
              className="mt-2 h-11 w-full rounded-[4px] border border-line bg-white px-3 text-sm disabled:bg-mist"
            >
              <option value="">{loading ? "Loading hotels…" : "Select a hotel"}</option>
              {hotels.map((hotel) => (
                <option key={hotel.id} value={hotel.id}>{hotel.name} · {hotel.city}</option>
              ))}
            </select>
          </label>
          {error && <p role="alert" className="mt-3 text-xs text-red-800">{error}</p>}
        </Surface>

        {selectedHotel && (
          <div className="mt-8">
            <PageHeading
              eyebrow={`${selectedHotel.city} · HOTEL DINING`}
              title={`Dining at ${selectedHotel.name}`}
              description="Browse menus and place an order directly with this property's restaurant."
            />
            <div className="mt-5">
              <HotelRestaurants hotelId={selectedHotel.id} />
            </div>
          </div>
        )}
        {!loading && !error && !selectedHotel && !hotels.length && (
          <Surface className="mt-6 p-5 text-sm text-muted">No hotels are currently available.</Surface>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
