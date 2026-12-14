"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookingStepper } from "@/components/booking-stepper";
import { BookingSummary } from "@/components/booking-summary";
import { FigmaIcon } from "@/components/figma-icon";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, PageHeading, Surface } from "@/components/ui";
import { useBooking } from "@/components/booking-provider";
import { BookingPolicyCard } from "@/components/booking-policy-card";

export default function BookingReviewPage() {
  const router = useRouter();
  const { guestDetails, checkInDate, checkOutDate, booking, selectedRoom, roomCount, guestsCount } = useBooking();
  const guestName = `${guestDetails.firstName} ${guestDetails.lastName}`.trim();
  const guestAddress = [guestDetails.street, guestDetails.city, guestDetails.state, guestDetails.postalCode, guestDetails.country].filter(Boolean).join(", ");
  const [agreed, setAgreed] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [error, setError] = useState("");
  const navigationInFlight = useRef(false);
  function continueToPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!agreed || navigationInFlight.current) return;
    if (!booking?.bookingId || !booking.bookingCode) {
      setError("Your reservation hold is missing. Return to guest details and reserve the room before paying.");
      return;
    }
    navigationInFlight.current = true;
    setContinuing(true);
    setError("");
    router.push(`/booking/payment?code=${encodeURIComponent(booking.bookingCode)}`);
  }

  return (
    <>
      <SiteHeader />
      <BookingStepper active={2} />
      <main className="mx-auto grid max-w-[1160px] gap-6 px-5 py-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-0">
        <form onSubmit={continueToPayment}>
          <fieldset disabled={continuing} aria-busy={continuing} className="m-0 min-w-0 border-0 p-0">
          <PageHeading title="One last look before you go." description="Everything for your coastal escape, all in one place." />
          <Surface className="mt-6 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Your stay</h2>
              <Button href="/booking/room" variant="outline" className="min-h-8 border-0 px-2" disabled={continuing}>Edit room &amp; dates</Button>
            </div>
            <h3 className="mt-4 text-lg font-semibold">Your selected stay</h3>
            <div className="mt-4 grid gap-3 rounded-[4px] bg-sky p-4 text-[10px] sm:grid-cols-3">
              <div><p className="text-muted">CHECK-IN</p><p className="mt-1 font-semibold">{formatStayDate(checkInDate)}</p><p className="mt-1 text-muted">From 3:00 PM IST</p></div>
              <div><p className="text-muted">CHECK-OUT</p><p className="mt-1 font-semibold">{formatStayDate(checkOutDate)}</p><p className="mt-1 text-muted">By 11:00 AM IST</p></div>
              <div><p className="text-muted">YOUR STAY</p><p className="mt-1 font-semibold">{Math.max(1, (Date.parse(`${checkOutDate}T00:00:00Z`) - Date.parse(`${checkInDate}T00:00:00Z`)) / 86400000)} nights</p><p className="mt-1 text-muted">{guestsCount} guests · {roomCount} {roomCount === 1 ? "room" : "rooms"}</p></div>
            </div>
            <p className="mt-4 text-[11px] font-semibold">{selectedRoom?.name || "Selected room"} · {selectedRoom?.beds || "Room details"}</p>
            <p className="mt-3 text-[10px] text-muted">{selectedRoom?.inclusions || selectedRoom?.detail || "Room inclusions are listed with your selected rate."}</p>
          </Surface>
          <Surface className="mt-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Guest information</h2>
              <Button href="/booking/guest" variant="outline" className="min-h-8 border-0 px-2" disabled={continuing}>Edit details</Button>
            </div>
            <div className="mt-4 grid gap-4 text-[11px] sm:grid-cols-2">
              <div><p className="font-semibold">{guestName || "Guest"}</p><p className="mt-2 text-muted">{guestDetails.email}</p><p className="mt-2 text-muted">{guestDetails.phone}</p></div>
              <div className="text-muted">{guestAddress || "Address not provided"}<br /><br />Arrival: {guestDetails.arrivalTime}</div>
            </div>
            {guestDetails.specialRequests && <p className="mt-4 border-t border-line pt-4 text-[10px] text-muted">Special request: {guestDetails.specialRequests}</p>}
          </Surface>
          <Surface className="mt-4 flex items-center justify-between gap-3 bg-mint p-5">
            <div>
              <h2 className="text-sm font-semibold">A little extra, on us</h2>
              <p className="mt-3 text-xs font-semibold">STAYEASE10 applied</p>
              <p className="mt-1 text-[10px] text-muted">You saved ₹2,400 on your first StayEase escape.</p>
            </div>
            <span className="text-xs font-semibold text-forest">− ₹2,400</span>
          </Surface>
          <div className="mt-4"><BookingPolicyCard room={selectedRoom} checkInDate={checkInDate} checkOutDate={checkOutDate} roomCount={roomCount} totalAmount={booking?.totalPrice} policySnapshot={booking} /></div>
          <Surface className="mt-3 p-5">
            <h2 className="text-sm font-semibold">Confirm you’ve reviewed the rate terms</h2>
            <label className="mt-4 flex items-start gap-2 text-[10px] text-stone-700">
              <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 accent-[#486958]" />
              <span>
                I agree to the{" "}
                <Link href="/terms#conduct" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  hotel policies
                </Link>
                ,{" "}
                <Link href="/terms#cancellation" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  cancellation policy
                </Link>
                , and{" "}
                <Link href="/terms" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  StayEase Terms & Conditions
                </Link>
                .
              </span>
            </label>
          </Surface>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <Button href="/booking/guest" variant="outline" disabled={continuing}>Back to guest details</Button>
            <Button type="submit" loading={continuing} disabled={!agreed}>
              {continuing ? "Opening payment…" : "Continue to payment"}
              {!continuing && <FigmaIcon name="arrow-right" className="h-4 w-4" />}
            </Button>
          </div>
          {error && <p role="alert" className="mt-3 rounded-[4px] bg-blush p-3 text-xs text-red-800">{error}</p>}
          </fieldset>
        </form>
        <div className="lg:sticky lg:top-24 lg:h-fit"><BookingSummary /></div>
      </main>
      <SiteFooter />
    </>
  );
}

function formatStayDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "Select a date";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
