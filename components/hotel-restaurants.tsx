"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, type HotelReviewStats, type Restaurant, type RestaurantReview } from "@/lib/api-client";
import { Button, Surface } from "@/components/ui";

type RestaurantFeedback = {
  reviews: RestaurantReview[];
  stats: HotelReviewStats;
};

const formatPrice = (price: number) => `₹${price.toLocaleString("en-IN")}`;
const stars = (rating: number) => "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating));

export function HotelRestaurants({ hotelId }: { hotelId: string }) {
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
  const user = api.getUser();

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

  return (
    <section id="restaurants" className="scroll-mt-24 border-t border-line pt-7">
      <div>
        <p className="mb-2 text-[10px] font-bold tracking-[1.4px] text-forest">DINE AT THE HOTEL</p>
        <h2 className="text-xl font-semibold">Restaurants and dining</h2>
        <p className="mt-2 text-xs text-muted">Explore the restaurants, menus, prices, and guest feedback at this property.</p>
      </div>
      {loading && <Surface className="mt-4 p-4 text-xs text-muted">Loading restaurant menus…</Surface>}
      {!loading && error && <p role="alert" className="mt-4 rounded-[4px] bg-blush p-4 text-xs text-red-800">{error}</p>}
      {!loading && !error && !restaurants.length && <Surface className="mt-4 p-4 text-xs text-muted">This property has not listed a restaurant yet.</Surface>}

      <div className="mt-4 space-y-5">
        {restaurants.map((restaurant) => {
          const restaurantFeedback = feedback[restaurant._id];
          return (
            <Surface key={restaurant._id} className="overflow-hidden">
              {restaurant.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={restaurant.image} alt={restaurant.name} className="h-52 w-full object-cover" />
              )}
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">{restaurant.name}</h3>
                    {restaurant.cuisine.length > 0 && <p className="mt-1 text-[11px] text-forest">{restaurant.cuisine.join(" · ")}</p>}
                  </div>
                  {restaurantFeedback && (
                    <div className="rounded-[4px] bg-mint px-3 py-2 text-right">
                      <strong className="text-sm">{restaurantFeedback.stats.averageRating.toFixed(1)}</strong>
                      <p className="text-[9px] text-muted">{restaurantFeedback.stats.totalReviews} reviews</p>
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

                <div className="mt-5">
                  <h4 className="text-sm font-semibold">Menu</h4>
                  {restaurant.menuItems.filter((item) => item.isAvailable).length ? (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      {restaurant.menuItems.filter((item) => item.isAvailable).map((item) => (
                        <article key={item._id || `${item.name}-${item.category}`} className="flex gap-3 rounded-[4px] border border-line p-3">
                          {item.image && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.image} alt="" className="h-20 w-20 shrink-0 rounded-[4px] object-cover" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-3">
                              <div><h5 className="text-xs font-semibold">{item.name}</h5><p className="mt-1 text-[9px] text-forest">{item.category}</p></div>
                              <strong className="whitespace-nowrap text-xs">{formatPrice(item.price)}</strong>
                            </div>
                            {item.description && <p className="mt-2 text-[10px] leading-4 text-muted">{item.description}</p>}
                            {!!item.dietaryTags?.length && <p className="mt-2 text-[9px] text-muted">{item.dietaryTags.join(" · ")}</p>}
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : <p className="mt-2 text-xs text-muted">The menu is being updated. Please check back soon.</p>}
                </div>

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
        </Surface>
      )}
    </section>
  );
}
