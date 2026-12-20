"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type HotelReviewStats, type PublicReview } from "@/lib/api-client";
import type { Hotel } from "@/lib/data";
import { Button, Surface } from "@/components/ui";

type Place = { name: string; type: string; distance: string; query: string };
const placesByCity: Record<string, Place[]> = {
  Goa: [{ name: "Candolim Beach", type: "Beach", distance: "1.1 km", query: "Candolim Beach Goa" }, { name: "Fort Aguada", type: "Historic landmark", distance: "3.8 km", query: "Fort Aguada Goa" }, { name: "Panaji", type: "City centre", distance: "13 km", query: "Panaji Goa" }],
  Jaipur: [{ name: "Hawa Mahal", type: "Historic landmark", distance: "5.2 km", query: "Hawa Mahal Jaipur" }, { name: "City Palace", type: "Museum", distance: "5.5 km", query: "City Palace Jaipur" }, { name: "Jaipur Junction", type: "Rail station", distance: "1.7 km", query: "Jaipur Junction" }],
  Udaipur: [{ name: "Lake Pichola", type: "Lake", distance: "0.6 km", query: "Lake Pichola Udaipur" }, { name: "City Palace", type: "Historic landmark", distance: "2.4 km", query: "City Palace Udaipur" }, { name: "Jagdish Temple", type: "Temple", distance: "2.7 km", query: "Jagdish Temple Udaipur" }],
  Kolkata: [{ name: "Victoria Memorial", type: "Museum", distance: "4.8 km", query: "Victoria Memorial Kolkata" }, { name: "Park Street", type: "Dining & nightlife", distance: "5.4 km", query: "Park Street Kolkata" }, { name: "Howrah Station", type: "Rail station", distance: "8.9 km", query: "Howrah Station Kolkata" }],
};
const defaultPlaces: Place[] = [{ name: "City centre", type: "Local area", distance: "3.5 km", query: "city centre" }, { name: "Local market", type: "Shopping", distance: "2.1 km", query: "local market" }, { name: "Airport", type: "Airport", distance: "18 km", query: "airport" }];
const policies = [{ title: "Check-in", lines: ["From 3:00 PM IST", "A government photo ID may be requested."] }, { title: "Check-out", lines: ["By 11:00 AM IST", "Late check-out is subject to availability."] }, { title: "Cancellation & payment", lines: ["Each room rate shows its exact free-cancellation deadline, refund amount and payment timing.", "Review the rate terms before selecting the room."] }, { title: "House rules", lines: ["No smoking in rooms.", "Pets and extra beds require property confirmation."] }];
const mapLink = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
const stars = (rating: number) => "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating));

function HotelReviewAvatar({ review }: { review: PublicReview }) {
  const [failed, setFailed] = useState(false);
  const initials = review.userName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "G";
  return review.userAvatar && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={review.userAvatar} alt={`${review.userName}'s profile`} onError={() => setFailed(true)} className="h-10 w-10 shrink-0 rounded-full object-cover" />
  ) : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest/10 text-xs font-bold text-forest">{initials}</span>;
}

function HotelReviewsDialog({ hotel, reviews, reviewStats, reviewsError, reviewsLoading, onClose }: { hotel: Hotel; reviews: PublicReview[]; reviewStats: HotelReviewStats | null; reviewsError: boolean; reviewsLoading: boolean; onClose: () => void }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const latestReviews = reviews.slice(0, 10);
  return <div role="dialog" aria-modal="true" aria-labelledby="hotel-review-dialog-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={onClose}>
    <div className="w-full max-w-2xl rounded-2xl border border-line bg-white p-5 shadow-2xl sm:p-6" onClick={(event) => event.stopPropagation()}>
      <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
        <div>
          <p className="text-[10px] font-bold tracking-[1.3px] text-forest">GUEST FEEDBACK</p>
          <h2 id="hotel-review-dialog-title" className="mt-1 text-lg font-semibold">Latest reviews for {hotel.name}</h2>
          <p className="mt-1 text-xs text-muted">Showing {latestReviews.length} of {reviewStats?.totalReviews ?? hotel.reviews} reviews</p>
        </div>
        <button type="button" autoFocus onClick={onClose} aria-label="Close reviews" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-lg text-muted hover:bg-mist">×</button>
      </div>
      <div className="mt-4 max-h-[65vh] space-y-3 overflow-y-auto pr-2">
        {reviewsLoading ? <p className="rounded-lg bg-mist p-4 text-xs text-muted">Loading reviews…</p> : reviewsError ? <p role="alert" className="rounded-lg bg-blush p-4 text-xs text-red-800">Reviews are unavailable right now. Please try again later.</p> : latestReviews.length ? latestReviews.map((review) => (
          <article key={review._id} className="rounded-xl border border-line bg-mist/40 p-4">
            <div className="flex items-start gap-3">
              <HotelReviewAvatar review={review} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="truncate text-xs font-semibold">{review.userName}</p>
                  {review.verifiedBooking && <span className="rounded-full bg-mint px-2 py-1 text-[9px] font-semibold text-forest">✓ Verified stay</span>}
                </div>
                <p className="mt-1 text-[11px] tracking-wide text-amber-600">{stars(review.rating)} <span className="ml-1 text-muted">{review.rating} / 5</span></p>
                <p className="mt-1 text-[10px] text-muted">{review.createdAt ? new Date(review.createdAt).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" }) : "Guest review"}</p>
              </div>
            </div>
            {review.title && <h3 className="mt-3 text-xs font-semibold">{review.title}</h3>}
            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted">{review.comment}</p>
            {review.ratingsBreakdown && <div className="mt-3 flex flex-wrap gap-2">{Object.entries(review.ratingsBreakdown).filter((entry): entry is [string, number] => typeof entry[1] === "number").map(([label, value]) => <span key={label} className="rounded-full bg-white px-2.5 py-1 text-[9px] text-muted">{label.replaceAll("ForMoney", " for money")}: {value}/5</span>)}</div>}
          </article>
        )) : <p className="rounded-lg bg-mist p-4 text-xs text-muted">No guest reviews are available yet.</p>}
      </div>
    </div>
  </div>;
}

export function HotelDetailsExperience({ hotel, gallery, showGallery = false, reviewsOpen = false, onCloseReviews }: { hotel: Hotel; gallery: string[]; showGallery?: boolean; reviewsOpen?: boolean; onCloseReviews?: () => void }) {
  const [galleryOpen, setGalleryOpen] = useState(false); const [imageIndex, setImageIndex] = useState(0);
  const [reviews, setReviews] = useState<PublicReview[]>([]); const [reviewsError, setReviewsError] = useState(false);
  const [reviewStats, setReviewStats] = useState<HotelReviewStats | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(!showGallery);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const places = useMemo(() => placesByCity[hotel.city] || defaultPlaces, [hotel.city]);
  const mapQuery = selectedPlace ? `${selectedPlace.query}, ${hotel.city}` : `${hotel.name}, ${hotel.location}`;
  useEffect(() => { if (showGallery) return; let active = true; setReviewsLoading(true); Promise.all([api.getHotelReviews(hotel.id), api.getHotelReviewStats(hotel.id)]).then(([items, stats]) => { if (active) { setReviews(items); setReviewStats(stats); } }).catch(() => { if (active) setReviewsError(true); }).finally(() => { if (active) setReviewsLoading(false); }); return () => { active = false; }; }, [hotel.id, showGallery]);
  useEffect(() => { if (!galleryOpen) return; const close = (event: KeyboardEvent) => { if (event.key === "Escape") setGalleryOpen(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [galleryOpen]);

  return <>
    {reviewsOpen && !showGallery && <HotelReviewsDialog hotel={hotel} reviews={reviews} reviewStats={reviewStats} reviewsError={reviewsError} reviewsLoading={reviewsLoading} onClose={onCloseReviews || (() => undefined)} />}
    {showGallery && <section aria-label="Photo gallery" className="relative grid h-[290px] gap-2 overflow-hidden rounded-[8px] sm:h-[420px] sm:grid-cols-[1.45fr_1fr] lg:h-[470px] 2xl:h-[510px]">
      <button type="button" onClick={() => { setImageIndex(0); setGalleryOpen(true); }} className="group overflow-hidden text-left">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={gallery[0]} alt={`${hotel.name} exterior`} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]" /></button>
      <div className="hidden grid-cols-2 grid-rows-2 gap-2 sm:grid">{Array.from({ length: 4 }, (_, i) => gallery[(i + 1) % gallery.length]).map((src, index) => <button key={`${src}-${index}`} type="button" onClick={() => { setImageIndex(index + 1); setGalleryOpen(true); }} className="group overflow-hidden text-left">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={src} alt={`${hotel.name} photo ${index + 2}`} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" /></button>)}</div>
      <Button type="button" variant="outline" onClick={() => setGalleryOpen(true)} className="absolute bottom-3 right-3 min-h-9 bg-white/95">▦ View all photos</Button>
    </section>}
    {!showGallery && <>
    <section id="amenities" className="scroll-mt-24 border-t border-line pt-7"><h2 className="text-xl font-semibold">Amenities at {hotel.name}</h2><p className="mt-2 text-xs text-muted">Everything included with your stay, subject to property availability.</p><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{hotel.features.map((feature) => <div key={feature} className="flex items-center gap-2 rounded-[4px] bg-mist px-3 py-3 text-xs"><span className="text-forest">✓</span>{feature}</div>)}</div></section>
    <section id="reviews" className="scroll-mt-24 border-t border-line pt-7"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Guest reviews</h2><p className="mt-1 text-xs text-muted">Feedback from guests who have stayed at this property.</p></div><div className="rounded-[4px] bg-mint px-4 py-2 text-right"><strong className="text-lg">{reviewStats?.averageRating ?? hotel.rating}</strong><span className="ml-2 text-[11px] text-muted">{reviewStats?.totalReviews ?? hotel.reviews} reviews</span></div></div>{reviews.length ? <div className="mt-4 grid gap-3 md:grid-cols-3">{reviews.slice(0, 3).map((review) => <Surface key={review._id} className="p-4"><div className="flex items-start justify-between gap-2"><div><p className="text-xs font-semibold">{review.userName}</p><p className="mt-1 text-[11px] text-forest">{stars(review.rating)}</p></div>{review.verifiedBooking && <span className="rounded-full bg-mint px-2 py-1 text-[9px] font-semibold text-forest">✓ Verified stay</span>}</div>{review.title && <p className="mt-3 text-xs font-semibold">{review.title}</p>}<p className="mt-2 line-clamp-4 text-xs leading-5 text-muted">{review.comment}</p></Surface>)}</div> : <Surface className="mt-4 p-4 text-xs text-muted">{reviewsError ? "Reviews are unavailable right now. Please try again later." : "No guest reviews yet. Be the first to share your stay after checkout."}</Surface>}</section>
    <section id="location" className="scroll-mt-24 border-t border-line pt-7"><h2 className="text-xl font-semibold">Location and nearby places</h2><p className="mt-2 text-xs text-muted">{hotel.location}</p><div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(260px,0.65fr)]"><Surface className="overflow-hidden"><div className="relative h-[320px] bg-sky"><iframe title={`Google map for ${mapQuery}`} className="h-full w-full border-0" loading="lazy" src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=14&output=embed`} /><a href={mapLink(mapQuery)} target="_blank" rel="noreferrer" className="absolute bottom-3 left-3 rounded-[4px] bg-white px-3 py-2 text-[11px] font-semibold text-forest shadow-soft hover:underline">Open in Google Maps ↗</a></div><div className="flex flex-wrap items-center justify-between gap-2 p-3"><p className="text-[11px] text-muted">{selectedPlace ? `Selected: ${selectedPlace.name}` : "Select a nearby place to update the map."}</p><a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-forest hover:underline">Get directions ↗</a></div></Surface><div className="space-y-2">{places.map((place) => <button key={place.name} type="button" onClick={() => setSelectedPlace(place)} className={`w-full rounded-[4px] border p-3 text-left transition ${selectedPlace?.name === place.name ? "border-forest bg-mint" : "border-line bg-white hover:border-forest"}`}><div className="flex justify-between gap-3"><span className="text-xs font-semibold">{place.name}</span><span className="text-[11px] text-muted">{place.distance}</span></div><p className="mt-1 text-[11px] text-muted">{place.type}</p></button>)}</div></div></section>
    <section id="policies" className="scroll-mt-24 border-t border-line pt-7"><h2 className="text-xl font-semibold">Policies and stay rules</h2><div className="mt-4 grid gap-3 md:grid-cols-2">{policies.map((policy) => <Surface key={policy.title} className="p-4"><h3 className="text-sm font-semibold">{policy.title}</h3><ul className="mt-2 space-y-2 text-xs leading-5 text-muted">{policy.lines.map((line) => <li key={line}>{line}</li>)}</ul></Surface>)}</div></section>
    </>}
    {showGallery && galleryOpen && <div role="dialog" aria-modal="true" aria-label="Hotel photo gallery" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setGalleryOpen(false)}><div className="relative w-full max-w-5xl" onClick={(event) => event.stopPropagation()}><button type="button" onClick={() => setGalleryOpen(false)} className="absolute -top-10 right-0 text-sm font-semibold text-white">Close ×</button>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={gallery[imageIndex % gallery.length]} alt={`${hotel.name} gallery photo ${imageIndex + 1}`} className="max-h-[75vh] w-full rounded-[6px] object-contain" /><div className="mt-3 flex items-center justify-between"><Button type="button" variant="outline" className="min-h-9 bg-white" onClick={() => setImageIndex((imageIndex - 1 + gallery.length) % gallery.length)}>← Previous</Button><span className="text-xs text-white">{imageIndex + 1} / {gallery.length}</span><Button type="button" variant="outline" className="min-h-9 bg-white" onClick={() => setImageIndex((imageIndex + 1) % gallery.length)}>Next →</Button></div></div></div>}
  </>;
}
