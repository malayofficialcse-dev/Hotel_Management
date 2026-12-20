"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, type HotelReviewStats, type Restaurant, type RestaurantMenuItem, type RestaurantReview, type UserSession } from "@/lib/api-client";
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

function ReviewerAvatar({ review }: { review: RestaurantReview }) {
  const [failed, setFailed] = useState(false);
  const initials = review.userName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "G";
  return review.avatarUrl && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={review.avatarUrl} alt={`${review.userName}'s profile`} onError={() => setFailed(true)} className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-white" />
  ) : (
    <span aria-label={`${review.userName}'s profile`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest/10 text-xs font-bold text-forest ring-2 ring-white">{initials}</span>
  );
}

function FoodCarousel({ dishes, restaurantName, featured }: { dishes: RestaurantMenuItem[]; restaurantName: string; featured: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const activeDishIndex = dishes.length ? activeIndex % dishes.length : 0;

  useEffect(() => {
    if (paused || dishes.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % dishes.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [dishes.length, paused]);

  if (!dishes.length) return null;

  return (
    <div
      role="region"
      aria-label={`Popular dishes at ${restaurantName}`}
      className="relative mt-2 overflow-hidden rounded-xl"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="overflow-hidden">
        <div
          className="flex transition-transform duration-500 ease-in-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${activeDishIndex * 100}%)` }}
        >
          {dishes.map((dish) => (
            <div key={dish._id || `${dish.name}-${dish.category}`} className={`relative min-w-full overflow-hidden bg-mist ${featured ? "h-44 sm:h-52" : "h-36"}`}>
              <DiningImage
                src={dish.image}
                fallback={DISH_IMAGE_FALLBACK}
                alt={dish.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
              <div className="absolute inset-x-3 bottom-3 text-white">
                <p className="truncate text-[11px] font-semibold drop-shadow">{dish.name}</p>
                <p className="mt-1 text-[10px] font-semibold text-white/90">{formatPrice(dish.price)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      {dishes.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Show previous dish"
            onClick={() => setActiveIndex((current) => (current - 1 + dishes.length) % dishes.length)}
            className="absolute left-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-sm font-bold text-forest shadow transition hover:bg-white"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Show next dish"
            onClick={() => setActiveIndex((current) => (current + 1) % dishes.length)}
            className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-sm font-bold text-forest shadow transition hover:bg-white"
          >
            ›
          </button>
          <div className="absolute bottom-1.5 right-3 flex items-center gap-1" aria-label={`${activeDishIndex + 1} of ${dishes.length} dishes`}>
            {dishes.map((dish, index) => (
              <button
                key={dish._id || `${dish.name}-${dish.category}`}
                type="button"
                aria-label={`Show ${dish.name}`}
                aria-pressed={index === activeDishIndex}
                onClick={() => setActiveIndex(index)}
                className={`h-1.5 rounded-full transition-all ${index === activeDishIndex ? "w-4 bg-white" : "w-1.5 bg-white/60"}`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function HotelRestaurants({
  hotelId,
  hotelNames = {},
}: {
  hotelId: string;
  hotelNames?: Record<string, string>;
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
  const [menuQuery, setMenuQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All dishes");

  useEffect(() => {
    const syncUser = () => {
      const current = api.getUser();
      setUser(current);
    };
    syncUser();
    window.addEventListener("stayease-user-updated", syncUser);
    return () => window.removeEventListener("stayease-user-updated", syncUser);
  }, []);

  useEffect(() => {
    setActiveCategory("All dishes");
    setMenuQuery("");
  }, [hotelId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    (hotelId === "all" ? api.getAllRestaurants() : api.getRestaurantsForHotel(hotelId))
      .then(async (rows) => {
        const feedbackEntries = await Promise.all(rows.map(async (restaurant) => {
          const [reviewsResult, statsResult] = await Promise.allSettled([
            api.getRestaurantReviews(restaurant._id),
            api.getRestaurantReviewStats(restaurant._id),
          ]);
          return [restaurant._id, {
            reviews: reviewsResult.status === "fulfilled" ? reviewsResult.value : [],
            stats: statsResult.status === "fulfilled"
              ? statsResult.value
              : { totalReviews: 0, averageRating: 0, ratingDistribution: {} },
          }] as const;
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
      setNotice("Thank you — your review is now visible on the restaurant page.");
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : "Could not submit your restaurant review.");
    } finally {
      setSubmitting(false);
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
      restaurant.address || "",
      hotelNames[restaurant.hotelId] || restaurant.hotelId,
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
        <p className="mb-2 text-[10px] font-bold tracking-[1.4px] text-forest">STAYEASE RESTAURANTS</p>
          <h2 className="text-xl font-semibold">Choose your restaurant</h2>
          <p className="mt-2 text-xs text-muted">Preview the dining room and dishes, then open the animated table plan to book.</p>
        </div>
        {user?.role === "CUSTOMER" && <Link href="/restaurants/reservations" className="text-[10px] font-semibold text-forest underline">My dining reservations</Link>}
      </div>
      {loading && <Surface className="mt-4 p-4 text-xs text-muted">Loading restaurant menus…</Surface>}
      {!loading && error && <p role="alert" className="mt-4 rounded-[4px] bg-blush p-4 text-xs text-red-800">{error}</p>}
      {!loading && !error && !restaurants.length && <Surface className="mt-4 p-4 text-xs text-muted">No active restaurants are listed for this selection yet.</Surface>}

      {!!restaurants.length && (
        <div className="mt-5 rounded-xl border border-line bg-white p-4 shadow-sm sm:flex sm:items-center sm:gap-5">
          <label className="block min-w-0 flex-1 text-[10px] font-semibold text-muted">
            SEARCH RESTAURANTS, HOTELS OR DISHES
            <input
              type="search"
              value={menuQuery}
              onChange={(event) => setMenuQuery(event.target.value)}
              placeholder="Try a city, hotel, restaurant, or dish"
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

      <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {visibleRestaurants.map(({ restaurant, menuItems }, index) => {
          const restaurantFeedback = feedback[restaurant._id];
          const featuredDishes = menuItems.slice(0, 3);
          const isFeatured = index === 0;
          const isWide = index > 0 && index % 3 === 2;
          return (
            <article
              key={restaurant._id}
              className={`group overflow-hidden rounded-2xl border border-line bg-white shadow-[0_6px_24px_rgba(24,43,36,0.045)] transition duration-300 hover:-translate-y-1 hover:border-forest/30 hover:shadow-[0_18px_42px_rgba(24,43,36,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${isFeatured ? "xl:col-span-2 xl:grid xl:grid-cols-[1.05fr_.95fr]" : isWide ? "sm:col-span-2 sm:grid sm:grid-cols-[.8fr_1.2fr] xl:col-span-2" : ""}`}
            >
              <Link
                href={`/restaurants/reserve?restaurantId=${encodeURIComponent(restaurant._id)}`}
                aria-label={`Explore ${restaurant.name}, view its dishes and book a table`}
                className={`group/image relative block overflow-hidden bg-mist ${isFeatured ? "h-60 sm:h-[300px] xl:h-full xl:min-h-[430px]" : isWide ? "h-56 sm:h-full sm:min-h-[310px]" : "h-52"}`}
              >
                <DiningImage
                  key={`${restaurant._id}-${restaurant.image || "fallback"}`}
                  src={restaurant.image}
                  fallback={RESTAURANT_IMAGE_FALLBACK}
                  alt={restaurant.name}
                  className="h-full w-full object-cover transition duration-500 group-hover/image:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/5 to-transparent" />
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-forest shadow-sm">
                  {restaurant.cuisine[0] || "Hotel dining"}
                </span>
                {isFeatured && <span className="absolute bottom-[92px] left-4 rounded-full border border-white/50 bg-black/20 px-3 py-1 text-[9px] font-semibold uppercase tracking-[1.2px] text-white backdrop-blur-sm">Featured dining</span>}
                {restaurantFeedback && (
                  <span className="absolute right-3 top-3 rounded-full bg-white/95 px-3 py-1.5 text-[10px] font-bold text-ink shadow-sm">
                    {restaurantFeedback.stats.totalReviews > 0
                      ? `${restaurantFeedback.stats.averageRating.toFixed(1)} ★ · ${restaurantFeedback.stats.totalReviews}`
                      : "New"}
                  </span>
                )}
                <div className="absolute inset-x-4 bottom-4 text-white">
                  <h3 className="text-xl font-semibold drop-shadow">{restaurant.name}</h3>
                  <p className="mt-1 text-[10px] text-white/90">{restaurant.cuisine.join(" · ") || restaurant.address}</p>
                  <p className="mt-1 text-[9px] text-white/80">{hotelNames[restaurant.hotelId] || restaurant.hotelId.replaceAll("-", " ")}</p>
                </div>
              </Link>

              <div className={`flex min-w-0 flex-col p-4 sm:p-5 ${isFeatured ? "xl:justify-center xl:p-7" : ""}`}>
                <div className="flex items-center justify-between gap-3 text-[10px] text-muted">
                  <span className="truncate">{restaurant.openingHours || "Open daily"}</span>
                  <span className="shrink-0">{restaurant.priceRange || `${menuItems.length} dishes`}</span>
                </div>
                {restaurant.description && <p className={`mt-2 overflow-hidden text-[10px] leading-5 text-muted ${isFeatured ? "line-clamp-3 xl:text-xs" : "line-clamp-2 min-h-10"}`}>{restaurant.description}</p>}

                <div className="mt-4 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold">Popular from the menu</h4>
                  <span className="text-[9px] text-muted">{menuItems.length} dishes</span>
                </div>
                {featuredDishes.length ? (
                  <FoodCarousel dishes={featuredDishes} restaurantName={restaurant.name} featured={isFeatured} />
                ) : <p className="mt-3 text-[10px] text-muted">Open the restaurant to explore its menu.</p>}

                <Link
                  href={`/restaurants/reserve?restaurantId=${encodeURIComponent(restaurant._id)}`}
                  className="mt-4 flex min-h-10 items-center justify-between rounded-lg bg-forest px-3.5 text-[10px] font-semibold text-white transition hover:bg-[#344d40]"
                >
                  <span>View restaurant &amp; choose a table</span><span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      {restaurants.some((restaurant) => (feedback[restaurant._id]?.reviews.length || 0) > 0) && (
        <section aria-labelledby="restaurant-feedback-heading" className="mt-8">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold tracking-[1.4px] text-forest">GUEST VOICES</p>
              <h2 id="restaurant-feedback-heading" className="mt-1 text-xl font-semibold">What diners are saying</h2>
            </div>
            <p className="text-xs text-muted">Ratings and feedback from restaurant guests</p>
          </div>
          <div className="space-y-5">
            {restaurants.map((restaurant) => {
              const restaurantFeedback = feedback[restaurant._id];
              if (!restaurantFeedback?.reviews.length) return null;
              return (
                <Surface key={restaurant._id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                    <h3 className="text-sm font-semibold">{restaurant.name}</h3>
                    <p className="text-xs font-semibold text-ink"><span className="text-amber-600">{stars(restaurantFeedback.stats.averageRating)}</span> {restaurantFeedback.stats.averageRating.toFixed(1)} <span className="font-normal text-muted">· {restaurantFeedback.stats.totalReviews} {restaurantFeedback.stats.totalReviews === 1 ? "review" : "reviews"}</span></p>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {restaurantFeedback.reviews.map((review) => (
                      <article key={review._id} className="rounded-xl border border-line bg-mist/40 p-4">
                        <div className="flex items-center gap-3">
                          <ReviewerAvatar review={review} />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-xs font-semibold">{review.userName}</p>
                              {review.isDemo && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-amber-800">Demo</span>}
                            </div>
                            <p className="mt-0.5 text-[10px] text-muted">{new Date(review.createdAt).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" })}</p>
                          </div>
                        </div>
                        <p className="mt-3 text-sm tracking-wide text-amber-600" aria-label={`${review.rating} out of 5 stars`}>{stars(review.rating)}</p>
                        {review.title && <h4 className="mt-2 text-xs font-semibold">{review.title}</h4>}
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted">{review.comment || "Left a rating without a written comment."}</p>
                      </article>
                    ))}
                  </div>
                </Surface>
              );
            })}
          </div>
        </section>
      )}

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
        </Surface>
      )}
    </section>
  );
}
