"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, type HotelReviewStats, type Restaurant, type RestaurantReview, type UserSession } from "@/lib/api-client";
import { Button, Surface } from "@/components/ui";

type RestaurantFeedback = {
  reviews: RestaurantReview[];
  stats: HotelReviewStats;
};

const formatPrice = (price: number) => `₹${price.toLocaleString("en-IN")}`;
const stars = (rating: number) => "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating));
const RESTAURANT_IMAGE_FALLBACK = "https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1400&q=80";
const DISH_IMAGE_FALLBACK = "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=500&q=80";

function DiningImage({ src, fallback, alt, className }: { src?: string; fallback: string; alt: string; className: string }) {
  const [imageSrc, setImageSrc] = useState(src?.trim() || fallback);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageSrc}
      alt={alt}
      className={className}
      onError={() => {
        if (imageSrc !== fallback) setImageSrc(fallback);
      }}
    />
  );
}

export function HotelRestaurants({
  hotelId,
  preferredFulfillment = "DINE_IN",
}: {
  hotelId: string;
  preferredFulfillment?: "DINE_IN" | "TAKEAWAY";
}) {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [feedback, setFeedback] = useState<Record<string, RestaurantFeedback>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [notice, setNotice] = useState("");
  const [restaurantId, setRestaurantId] = useState("");
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [user, setUser] = useState<UserSession | null>(null);
  const [phone, setPhone] = useState("");
  const [cart, setCart] = useState<Record<string, Record<string, number>>>({});
  const [fulfillment, setFulfillment] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [orderNote, setOrderNote] = useState("");
  const [reservationDate, setReservationDate] = useState("");
  const [reservationTime, setReservationTime] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [menuQuery, setMenuQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All dishes");
  const [transactionError, setTransactionError] = useState("");
  const [transactionNotice, setTransactionNotice] = useState("");
  const [activeTransaction, setActiveTransaction] = useState("");
  const [today, setToday] = useState("");

  useEffect(() => {
    const syncUser = () => {
      const current = api.getUser();
      setUser(current);
      setPhone((value) => value || current?.phone || "");
    };
    const localDate = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    setToday(localDate);
    setReservationDate(localDate);
    syncUser();
    window.addEventListener("stayease-user-updated", syncUser);
    return () => window.removeEventListener("stayease-user-updated", syncUser);
  }, []);

  useEffect(() => {
    setFulfillment(preferredFulfillment);
  }, [preferredFulfillment]);

  useEffect(() => {
    setActiveCategory("All dishes");
    setMenuQuery("");
  }, [hotelId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api.getRestaurantsForHotel(hotelId)
      .then(async (rows) => {
        const feedbackEntries = await Promise.all(rows.map(async (restaurant) => {
          const [reviews, stats] = await Promise.all([
            api.getRestaurantReviews(restaurant._id),
            api.getRestaurantReviewStats(restaurant._id),
          ]);
          return [restaurant._id, { reviews, stats }] as const;
        }));
        if (active) {
          setRestaurants(rows);
          setFeedback(Object.fromEntries(feedbackEntries));
          setRestaurantId((current) => rows.some((item) => item._id === current) ? current : rows[0]?._id || "");
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Restaurant information is unavailable.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [hotelId]);

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurantId) return;
    setSubmitting(true);
    setReviewError("");
    setNotice("");
    try {
      await api.createRestaurantReview(restaurantId, { rating, title: title.trim(), comment: comment.trim() });
      setTitle("");
      setComment("");
      setNotice("Thank you — your restaurant review was submitted and will appear after moderation.");
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Could not submit your restaurant review.");
    } finally {
      setSubmitting(false);
    }
  }

  function changeCart(restaurant: Restaurant, menuItemId: string, delta: number) {
    setCart((current) => {
      const restaurantCart = { ...(current[restaurant._id] || {}) };
      const next = (restaurantCart[menuItemId] || 0) + delta;
      if (next <= 0) delete restaurantCart[menuItemId];
      else restaurantCart[menuItemId] = next;
      return { ...current, [restaurant._id]: restaurantCart };
    });
    setTransactionError("");
    setTransactionNotice("");
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>, restaurant: Restaurant) {
    event.preventDefault();
    const items = Object.entries(cart[restaurant._id] || {}).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (!items.length) {
      setTransactionError("Add at least one available dish to your order.");
      return;
    }
    setActiveTransaction(restaurant._id);
    setTransactionError("");
    setTransactionNotice("");
    try {
      const order = await api.createRestaurantOrder(restaurant._id, {
        items,
        fulfillment,
        phone,
        note: orderNote.trim() || undefined,
      });
      setCart((current) => ({ ...current, [restaurant._id]: {} }));
      setOrderNote("");
      setTransactionNotice(`${order.orderNumber} placed. Pay ${formatPrice(order.total)} at the restaurant. Order status: ${order.status}.`);
    } catch (cause) {
      setTransactionError(cause instanceof Error ? cause.message : "Could not place your order.");
    } finally {
      setActiveTransaction("");
    }
  }

  async function submitTableReservation(event: FormEvent<HTMLFormElement>, restaurant: Restaurant) {
    event.preventDefault();
    setActiveTransaction(restaurant._id);
    setTransactionError("");
    setTransactionNotice("");
    try {
      const reservation = await api.createRestaurantTableReservation(restaurant._id, {
        date: reservationDate,
        time: reservationTime,
        partySize,
        phone,
      });
      setTransactionNotice(`Table request submitted for ${restaurant.name} on ${reservation.date} at ${reservation.time}. It is pending staff confirmation.`);
    } catch (cause) {
      setTransactionError(cause instanceof Error ? cause.message : "Could not request a table.");
    } finally {
      setActiveTransaction("");
    }
  }

  const categories = Array.from(new Set(
    restaurants.flatMap((restaurant) => restaurant.menuItems
      .filter((item) => item.isAvailable)
      .map((item) => item.category.trim())
      .filter(Boolean)),
  )).sort((a, b) => a.localeCompare(b));
  const normalizedQuery = menuQuery.trim().toLowerCase();
  const visibleRestaurants = restaurants.map((restaurant) => {
    const restaurantMatches = !normalizedQuery || [
      restaurant.name,
      restaurant.description || "",
      ...restaurant.cuisine,
    ].join(" ").toLowerCase().includes(normalizedQuery);
    const menuItems = restaurant.menuItems.filter((item) => {
      if (!item.isAvailable || (activeCategory !== "All dishes" && item.category.trim() !== activeCategory)) return false;
      return restaurantMatches || !normalizedQuery ||
        `${item.name} ${item.description || ""} ${item.category}`.toLowerCase().includes(normalizedQuery);
    });
    return { restaurant, menuItems, restaurantMatches };
  }).filter(({ restaurantMatches, menuItems }) => restaurantMatches || menuItems.length > 0);

  return (
    <section id="restaurants" className="scroll-mt-24 border-t border-line pt-7">
      <div>
        <p className="mb-2 text-[10px] font-bold tracking-[1.4px] text-forest">DINE AT THE HOTEL</p>
        <h2 className="text-xl font-semibold">A taste of the good life</h2>
        <p className="mt-2 text-xs text-muted">Explore the restaurants, menus, prices, and guest feedback at this property.</p>
      </div>
      {loading && <Surface className="mt-4 p-4 text-xs text-muted">Loading restaurant menus…</Surface>}
      {!loading && error && <p role="alert" className="mt-4 rounded-[4px] bg-blush p-4 text-xs text-red-800">{error}</p>}
      {!loading && !error && !restaurants.length && <Surface className="mt-4 p-4 text-xs text-muted">This property has not listed a restaurant yet.</Surface>}

      {!!restaurants.length && (
        <div className="mt-5 rounded-xl border border-line bg-white p-4 shadow-sm sm:flex sm:items-center sm:gap-5">
          <label className="block min-w-0 flex-1 text-[10px] font-semibold text-muted">
            SEARCH DISHES OR RESTAURANTS
            <input
              type="search"
              value={menuQuery}
              onChange={(event) => setMenuQuery(event.target.value)}
              placeholder="Try biryani, seafood, or a restaurant name"
              className="mt-1.5 h-10 w-full rounded-lg border border-line bg-mist/50 px-3 text-xs text-ink placeholder:text-muted focus:border-forest focus:bg-white focus:outline-none"
            />
          </label>
          <span className="mt-3 shrink-0 text-[10px] font-medium text-muted sm:mt-5">
            {visibleRestaurants.reduce((sum, item) => sum + item.menuItems.length, 0)} dishes available
          </span>
        </div>
      )}
      {!!categories.length && (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Filter dishes by category">
          {["All dishes", ...categories].map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={activeCategory === category}
              onClick={() => setActiveCategory(category)}
              className={`shrink-0 rounded-full border px-4 py-2 text-[10px] font-semibold transition-colors ${activeCategory === category
                ? "border-forest bg-forest text-white"
                : "border-line bg-white text-muted hover:border-forest hover:text-forest"
                }`}
            >
              {category}
            </button>
          ))}
        </div>
      )}

      {!loading && !error && restaurants.length > 0 && visibleRestaurants.length === 0 && (
        <Surface className="mt-4 p-5 text-sm text-muted">No dishes or restaurants matched your search. Try another name or category.</Surface>
      )}

      <div className="mt-5 space-y-6">
        {visibleRestaurants.map(({ restaurant, menuItems }, restaurantIndex) => {
          const restaurantFeedback = feedback[restaurant._id];
          return (
            <Surface key={restaurant._id} className="overflow-hidden rounded-xl">
              <div className="grid md:grid-cols-[260px_minmax(0,1fr)]">
                <div className="relative min-h-[190px] overflow-hidden bg-mist md:min-h-full">
                  <DiningImage
                    key={`${restaurant._id}-${restaurant.image || "fallback"}`}
                    src={restaurant.image}
                    fallback={RESTAURANT_IMAGE_FALLBACK}
                    alt={restaurant.name}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </div>
                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex rounded-full bg-mint px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wide text-forest">Hotel restaurant</span>
                      <h3 className="mt-2 text-lg font-semibold">{restaurant.name}</h3>
                      {restaurant.cuisine.length > 0 && <p className="mt-1 text-[11px] text-forest">{restaurant.cuisine.join(" · ")}</p>}
                    </div>
                    {restaurantFeedback && (
                      <div className="rounded-lg bg-mint px-3 py-2 text-right">
                        {restaurantFeedback.stats.totalReviews > 0 ? (
                          <>
                            <strong className="text-sm">{restaurantFeedback.stats.averageRating.toFixed(1)}</strong>
                            <p className="text-[9px] text-muted">{restaurantFeedback.stats.totalReviews} reviews</p>
                          </>
                        ) : <strong className="text-[10px] text-forest">NEW</strong>}
                      </div>
                    )}
                  </div>
                  {restaurant.description && <p className="mt-3 max-w-3xl text-xs leading-5 text-muted">{restaurant.description}</p>}
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[10px] text-muted">
                    {restaurant.openingHours && <span>◷ {restaurant.openingHours}</span>}
                    {restaurant.priceRange && <span>{restaurant.priceRange}</span>}
                    {restaurant.phone && <a className="hover:text-forest" href={`tel:${restaurant.phone}`}>☎ {restaurant.phone}</a>}
                    {restaurant.address && <span>{restaurant.address}</span>}
                  </div>
                </div>
              </div>

              <div className="border-t border-line p-5">
                <div className="flex items-end justify-between gap-3">
                  <div><h4 className="text-sm font-semibold">On the menu</h4><p className="mt-1 text-[10px] text-muted">Explore dishes from {restaurant.name}.</p></div>
                  <span className="text-[10px] font-medium text-muted">{menuItems.length} items</span>
                </div>
                {menuItems.length ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {menuItems.map((item) => (
                        <article key={item._id || `${item.name}-${item.category}`} className="group overflow-hidden rounded-xl border border-line bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                          <div className="relative h-40 overflow-hidden bg-mist">
                            <DiningImage
                              key={`${item._id || item.name}-${item.image || "fallback"}`}
                              src={item.image}
                              fallback={DISH_IMAGE_FALLBACK}
                              alt={item.name}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                            {!!item.dietaryTags?.length && (
                              <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[9px] font-semibold text-forest shadow-sm">
                                {item.dietaryTags[0]}
                              </span>
                            )}
                          </div>
                          <div className="p-3.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h5 className="text-xs font-semibold">{item.name}</h5>
                                <p className="mt-1 text-[9px] font-medium text-forest">{item.category}</p>
                            </div>
                              <strong className="whitespace-nowrap text-xs">{formatPrice(item.price)}</strong>
                          </div>
                            {item.description && <p className="mt-2 h-8 overflow-hidden text-[10px] leading-4 text-muted">{item.description}</p>}
                            {user?.role === "CUSTOMER" && (
                              <button
                                type="button"
                                onClick={() => changeCart(restaurant, item._id || "", 1)}
                                disabled={!item._id}
                                className="mt-3 min-h-8 w-full rounded-lg border border-forest/30 bg-mint px-3 text-[10px] font-bold text-forest transition hover:bg-forest hover:text-white disabled:opacity-50"
                              >
                                {item._id && cart[restaurant._id]?.[item._id]
                                  ? `ADD MORE · ${cart[restaurant._id][item._id]} IN ORDER`
                                  : "ADD TO ORDER +"}
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                ) : <p className="mt-3 text-xs text-muted">No dishes match this filter. Try another category or search.</p>}

                <div className="mt-6 border-t border-line pt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div><h4 className="text-sm font-semibold">Guest reviews</h4><p className="mt-1 text-[10px] text-muted">Reviews shared by diners at this restaurant.</p></div>
                    <span className="text-sm text-forest">{restaurantFeedback ? stars(restaurantFeedback.stats.averageRating) : "☆☆☆☆☆"}</span>
                  </div>
                  {restaurantFeedback?.reviews.length ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {restaurantFeedback.reviews.slice(0, 6).map((review) => (
                        <article key={review._id} className="rounded-[4px] bg-mist p-3">
                          <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{review.userName}</p><span className="text-[10px] text-forest">{stars(review.rating)}</span></div>
                          {review.title && <p className="mt-2 text-[11px] font-medium">{review.title}</p>}
                          <p className="mt-1 text-[11px] leading-5 text-muted">{review.comment}</p>
                          <p className="mt-2 text-[9px] text-muted">{new Date(review.createdAt).toLocaleDateString("en-IN")}</p>
                        </article>
                      ))}
                    </div>
                  ) : <p className="mt-3 text-xs text-muted">No published restaurant reviews yet.</p>}
                </div>

                {user?.role === "CUSTOMER" && (
                  <div className="mt-6 grid gap-5 border-t border-line pt-5 lg:grid-cols-2">
                    <form id={restaurantIndex === 0 ? "order-options" : undefined} onSubmit={(event) => void submitOrder(event, restaurant)} className="space-y-3 rounded-[4px] bg-mist p-4">
                      <div><h4 className="text-sm font-semibold">Your order</h4><p className="mt-1 text-[10px] text-muted">Dine in or takeaway · payment due at the restaurant.</p></div>
                      {Object.entries(cart[restaurant._id] || {}).map(([menuItemId, quantity]) => {
                        const menuItem = restaurant.menuItems.find((item) => item._id === menuItemId);
                        if (!menuItem) return null;
                        return <div key={menuItemId} className="flex items-center justify-between gap-2 text-[10px]">
                          <span>{menuItem.name} · {formatPrice(menuItem.price)}</span>
                          <span className="flex items-center gap-2"><button type="button" aria-label={`Remove one ${menuItem.name}`} onClick={() => changeCart(restaurant, menuItemId, -1)} className="h-6 w-6 rounded-full border border-line">−</button>{quantity}<button type="button" aria-label={`Add one ${menuItem.name}`} onClick={() => changeCart(restaurant, menuItemId, 1)} className="h-6 w-6 rounded-full border border-line">+</button></span>
                        </div>;
                      })}
                      <label className="block text-[10px] font-medium">Order type<select value={fulfillment} onChange={(event) => setFulfillment(event.target.value as "DINE_IN" | "TAKEAWAY")} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs"><option value="DINE_IN">Dine in</option><option value="TAKEAWAY">Takeaway</option></select></label>
                      <label className="block text-[10px] font-medium">Contact phone<input type="tel" required minLength={7} maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs" /></label>
                      <label className="block text-[10px] font-medium">Special instructions (optional)<textarea maxLength={1000} rows={2} value={orderNote} onChange={(event) => setOrderNote(event.target.value)} className="mt-1 w-full rounded-[4px] border border-line bg-white p-2 text-xs" /></label>
                      <Button type="submit" className="min-h-9 w-full" loading={activeTransaction === restaurant._id}>Place order · {formatPrice(restaurant.menuItems.filter((item) => item.isAvailable && item._id && cart[restaurant._id]?.[item._id]).reduce((sum, item) => sum + item.price * (cart[restaurant._id]?.[item._id || ""] || 0), 0))}</Button>
                    </form>

                    <form id={restaurantIndex === 0 ? "table-reservations" : undefined} onSubmit={(event) => void submitTableReservation(event, restaurant)} className="space-y-3 rounded-[4px] bg-mist p-4">
                      <div><h4 className="text-sm font-semibold">Request a table</h4><p className="mt-1 text-[10px] text-muted">The restaurant will confirm your request.</p></div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] font-medium">Date<input type="date" required min={today} value={reservationDate} onChange={(event) => setReservationDate(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs" /></label>
                        <label className="text-[10px] font-medium">Time<input type="time" required value={reservationTime} onChange={(event) => setReservationTime(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs" /></label>
                      </div>
                      <label className="block text-[10px] font-medium">Party size<select value={partySize} onChange={(event) => setPartySize(Number(event.target.value))} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs">{Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "guest" : "guests"}</option>)}</select></label>
                      <label className="block text-[10px] font-medium">Contact phone<input type="tel" required minLength={7} maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 h-9 w-full rounded-[4px] border border-line bg-white px-2 text-xs" /></label>
                      <Button type="submit" variant="outline" className="min-h-9 w-full" loading={activeTransaction === restaurant._id}>Request table</Button>
                    </form>
                  </div>
                )}
                {!user && <p className="mt-5 border-t border-line pt-4 text-xs text-muted">Sign in with a customer account to place food orders or request a table. <Link href="/auth/login" className="font-semibold text-forest underline">Sign in</Link></p>}
              </div>
            </Surface>
          );
        })}
      </div>

      {!!restaurants.length && (
        <Surface className="mt-5 p-5">
          <h3 className="text-sm font-semibold">Share your dining experience</h3>
          {!user ? (
            <p className="mt-2 text-xs text-muted">Please <Link href="/auth/login" className="font-semibold text-forest underline">sign in</Link> to leave a restaurant review.</p>
          ) : user.role !== "CUSTOMER" ? (
            <p className="mt-2 text-xs text-muted">Restaurant reviews can be submitted from a customer account.</p>
          ) : (
            <form onSubmit={(event) => void submitReview(event)} className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-[11px] font-medium">
                Restaurant
                <select value={restaurantId} onChange={(event) => setRestaurantId(event.target.value)} className="mt-2 h-10 w-full rounded-[4px] border border-line bg-white px-3 text-xs">
                  {restaurants.map((restaurant) => <option key={restaurant._id} value={restaurant._id}>{restaurant.name}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-medium">
                Rating
                <select value={rating} onChange={(event) => setRating(Number(event.target.value))} className="mt-2 h-10 w-full rounded-[4px] border border-line bg-white px-3 text-xs">
                  {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} / 5 · {stars(value)}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-medium sm:col-span-2">Title (optional)<input maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
              <label className="text-[11px] font-medium sm:col-span-2">Your review<textarea required maxLength={3000} rows={4} value={comment} onChange={(event) => setComment(event.target.value)} className="mt-2 w-full rounded-[4px] border border-line p-3 text-xs" /></label>
              {reviewError && <p role="alert" className="text-xs text-red-700 sm:col-span-2">{reviewError}</p>}
              {notice && <p role="status" className="text-xs text-forest sm:col-span-2">{notice}</p>}
              <div className="sm:col-span-2"><Button type="submit" loading={submitting}>Submit review</Button></div>
            </form>
          )}
          {user?.role === "CUSTOMER" && (
            <div aria-live="polite" className="mt-3 space-y-2">
              {transactionError && <p role="alert" className="rounded-[4px] bg-blush p-3 text-xs text-red-800">{transactionError}</p>}
              {transactionNotice && <p role="status" className="rounded-[4px] bg-mint p-3 text-xs text-forest">{transactionNotice} <Link href="/dining" className="ml-1 font-semibold underline">View My Dining</Link></p>}
            </div>
          )}
        </Surface>
      )}
    </section>
  );
}
