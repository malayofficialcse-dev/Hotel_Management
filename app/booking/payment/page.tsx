"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { BookingStepper } from "@/components/booking-stepper";
import { FigmaIcon } from "@/components/figma-icon";
import { BuildingIcon } from "@/components/icons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, PageHeading, Surface, TextField } from "@/components/ui";
import { useBooking } from "@/components/booking-provider";
import { api, type UserSession } from "@/lib/api-client";
import { getEffectivePermissions } from "@/lib/rbac";
import { RestaurantOrderCheckout } from "@/components/restaurant-order-checkout";
import { BookingPolicyCard } from "@/components/booking-policy-card";
import { formatPrice } from "@/lib/data";

const paymentMethods = [
  { id: "Credit / Debit card", label: "Credit / Debit Card", icon: "credit-card" as const },
  { id: "UPI", label: "UPI (GPay / PhonePe / QR)", icon: "phone" as const },
  { id: "Net Banking", label: "Net Banking", icon: "wallet" as const },
  { id: "Cash / Pay at Desk", label: "Cash / Pay at Desk", icon: "wallet" as const },
];

const popularBanks = [
  "State Bank of India (SBI)",
  "HDFC Bank",
  "ICICI Bank",
  "Axis Bank",
  "Kotak Mahindra Bank",
  "Punjab National Bank (PNB)",
  "Bank of Baroda",
];

const isDemoPaymentMode = process.env.NEXT_PUBLIC_PAYMENT_MODE === "demo";

type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayOptions = {
  key: string; order_id: string; amount: number; currency: string; name: string; description: string;
  prefill: { name: string; email: string; contact: string };
  handler: (result: RazorpayResult) => void;
  modal: { ondismiss: () => void };
  theme: { color: string };
};
declare global { interface Window { Razorpay?: new (options: RazorpayOptions) => { open: () => void }; } }

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => window.Razorpay ? resolve() : reject(new Error("Razorpay checkout could not be initialized."));
    script.onerror = () => reject(new Error("Could not load Razorpay checkout."));
    document.body.appendChild(script);
  });
}

function RazorpayBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 ${compact ? "text-xs" : "text-sm"}`} aria-label="Razorpay">
      <svg viewBox="0 0 32 32" aria-hidden="true" className={compact ? "h-6 w-6" : "h-8 w-8"}>
        <rect className="razorpay-mark-bg" width="32" height="32" rx="9" />
        <path d="M9 23 15.6 8h8L17 23h-5l4.2-9.3H14L9 23Z" fill="#3395ff" />
      </svg>
      <span className="razorpay-wordmark font-bold italic tracking-tight">Razorpay</span>
    </span>
  );
}

function displayStayDate(value: string) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export default function PaymentPage() {
  const { paymentMethod: ctxMethod, setPaymentMethod: setCtxMethod, booking: ctxBooking, setBooking, guestDetails, selectedRoom } = useBooking();
  const router = useRouter();

  const [paymentMethod, setPaymentMethod] = useState<string>("Credit / Debit card");
  const [loadingBooking, setLoadingBooking] = useState(false);
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState(false);
  const paymentInFlight = useRef(false);
  const [userChecked, setUserChecked] = useState(false);
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurantOrderId, setRestaurantOrderId] = useState("");
  const [paymentFlow, setPaymentFlow] = useState<"checkout" | "sms_link">("checkout");
  const [paymentLink, setPaymentLink] = useState<{
    paymentId: string; paymentLinkId: string; shortUrl: string; smsStatus: string; expiresAt: string;
  } | null>(null);

  useEffect(() => {
    const syncUser = () => {
      setUser(api.getUser());
      setUserChecked(true);
    };
    syncUser();
    window.addEventListener("stayease-user-updated", syncUser);
    return () => window.removeEventListener("stayease-user-updated", syncUser);
  }, []);

  const effectivePerms = user ? getEffectivePermissions(user) : null;
  const isSuperAdmin = Boolean(
    user && (user.role === "ADMIN" || user.email?.toLowerCase() === "mala@gmail.com")
  );
  const canViewReservations = Boolean(
    user && (isSuperAdmin || effectivePerms?.reservations?.view)
  );

  // Loaded or context booking
  const [bookingCode, setBookingCode] = useState<string>("");
  const [bookingId, setBookingId] = useState<string>("");
  const [hasExplicitBookingCode, setHasExplicitBookingCode] = useState(false);
  const [hotelName, setHotelName] = useState<string>("StayEase Luxury Hotel");
  const [roomTypeName, setRoomTypeName] = useState<string>("Deluxe Room");
  const [guestName, setGuestName] = useState<string>("");
  const [guestEmail, setGuestEmail] = useState<string>("");
  const [guestPhone, setGuestPhone] = useState<string>("");
  const [checkInDate, setCheckInDate] = useState<string>("2026-12-18");
  const [checkOutDate, setCheckOutDate] = useState<string>("2026-12-21");
  const [nights, setNights] = useState<number>(3);
  const [rooms, setRooms] = useState<number>(1);
  const [pricePerNight, setPricePerNight] = useState<number>(6800);
  const [taxesAndFees, setTaxesAndFees] = useState<number>(2448);
  const [totalPrice, setTotalPrice] = useState<number>(22848);
  const [bookingPaymentPolicy, setBookingPaymentPolicy] = useState<"PAY_NOW" | "PAY_AT_PROPERTY">(selectedRoom?.paymentPolicy || "PAY_NOW");

  // Method specific state
  const [upiId, setUpiId] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [selectedBank, setSelectedBank] = useState("HDFC Bank");
  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const restaurantOrderParam = params.get("restaurantOrder") || "";
    if (restaurantOrderParam) {
      setRestaurantOrderId(restaurantOrderParam);
      setError("");
      setLoadingBooking(false);
      return;
    }
    setRestaurantOrderId("");
    const codeParam = params.get("code") || params.get("bookingCode") || "";

    if (codeParam) {
      setHasExplicitBookingCode(true);
      setBookingId("");
      setBookingCode(codeParam);
      setTotalPrice(0);
      setPaymentLink(null);
      setLoadingBooking(true);
      setError("");
      api
        .getBookingByCode(codeParam)
        .then((b) => {
          if (!b?.id) {
            setError("We couldn't find that reservation. Return to guest details and create a new room hold.");
            return;
          }
          setBookingId(b.id || "");
          setBookingCode(b.booking_code || codeParam);
          setHotelName(b.hotel_name || "StayEase Luxury Hotel");
          setRoomTypeName(b.room_type_name || "Deluxe Room");
          setGuestName(`${b.guest_first_name || ""} ${b.guest_last_name || ""}`.trim() || "Guest");
          setGuestEmail(b.guest_email || "");
          setGuestPhone(b.guest_phone || "");
          setCardName(`${b.guest_first_name || ""} ${b.guest_last_name || ""}`.trim() || "Guest");
          setCheckInDate(b.check_in_date || "");
          setCheckOutDate(b.check_out_date || "");
          setNights(b.total_nights || 1);
          setRooms(b.room_count || 1);
          setPricePerNight(b.room_price_per_night || 0);
          setTaxesAndFees(b.taxes_and_fees || 0);
          setTotalPrice(b.total_price || 0);
          setBookingPaymentPolicy(b.payment_policy || selectedRoom?.paymentPolicy || "PAY_NOW");
        })
        .catch(() => {
          setBookingId("");
          setTotalPrice(0);
          setError("We couldn't load this reservation for your account. Sign in with the account used to create it, or return to guest details and make a new reservation.");
        })
        .finally(() => setLoadingBooking(false));
    } else if (ctxBooking) {
      setHasExplicitBookingCode(false);
      setBookingId(ctxBooking.bookingId || "");
      setBookingCode(ctxBooking.bookingCode || "");
      setTotalPrice(ctxBooking.totalPrice || 22848);
      setError("");
      if (ctxBooking.totalPrice) {
        const sub = Math.round(ctxBooking.totalPrice / 1.12);
        setTaxesAndFees(ctxBooking.totalPrice - sub);
      }
    } else {
      setHasExplicitBookingCode(false);
      setError("No active reservation was found. Return to guest details and reserve a room before paying.");
    }
  }, [ctxBooking]);

  useEffect(() => {
    const requiredMethod = bookingPaymentPolicy === "PAY_AT_PROPERTY"
      ? "Cash / Pay at Desk"
      : paymentMethod === "Cash / Pay at Desk" ? "Credit / Debit card" : paymentMethod;
    if (paymentMethod !== requiredMethod) {
      setPaymentMethod(requiredMethod);
      setCtxMethod(requiredMethod);
    }
  }, [bookingPaymentPolicy, paymentMethod, setCtxMethod]);

  useEffect(() => {
    const fullName = `${guestDetails.firstName} ${guestDetails.lastName}`.trim();
    if (!fullName && !guestDetails.email && !guestDetails.phone) return;
    setGuestName(fullName || "Guest");
    setGuestEmail(guestDetails.email);
    setGuestPhone(guestDetails.phone);
    setCardName(fullName);
  }, [guestDetails]);

  const contextBookingMatchesCode = !hasExplicitBookingCode && (!bookingCode || ctxBooking?.bookingCode === bookingCode);
  const activeBookingId = bookingId || (contextBookingMatchesCode ? ctxBooking?.bookingId : "") || "";
  const activeBookingCode = bookingCode || (contextBookingMatchesCode ? ctxBooking?.bookingCode : "") || "";
  const activeTotal = bookingId
    ? totalPrice
    : (contextBookingMatchesCode ? ctxBooking?.totalPrice : undefined) ?? totalPrice;

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (paymentInFlight.current) return;
    paymentInFlight.current = true;
    setProcessing(true);
    setError("");
    let navigationStarted = false;

    try {
      if (!activeBookingId || !activeBookingCode) {
        throw new Error("No active reservation was found. Return to guest details and reserve a room before paying.");
      }

      if (bookingPaymentPolicy === "PAY_AT_PROPERTY") {
        const confirmed = await api.confirmBooking(activeBookingId);
        if (!confirmed) throw new Error("Your room hold could not be confirmed. Please retry or contact support.");
        router.push(`/booking/confirmation?code=${encodeURIComponent(activeBookingCode)}`);
        navigationStarted = true;
        return;
      }

      if (paymentFlow === "sms_link") {
        if (paymentLink) throw new Error("A payment link has already been created for this reservation.");
        const createdLink = await api.createRazorpayPaymentLink(activeBookingId, activeBookingCode);
        setPaymentLink(createdLink);
        return;
      }

      // 1. Create or retrieve payment intent
      const intent = await api.createPaymentIntent(activeBookingId, activeBookingCode, activeTotal, paymentMethod);
      const paymentId = intent.paymentId || intent.id || "";
      if (!paymentId) throw new Error("Payment service did not return a payment ID.");

      let providerProof: Record<string, string> = {};
      if (intent.razorpayOrderId && intent.razorpayKeyId) {
        await loadRazorpay();
        if (!window.Razorpay) throw new Error("Razorpay checkout is unavailable.");
        const checkoutResult = await new Promise<RazorpayResult>((resolve, reject) => {
          const checkout = new window.Razorpay!({
            key: intent.razorpayKeyId,
            order_id: intent.razorpayOrderId,
            amount: Math.round(Number(intent.amount) * 100),
            currency: intent.currency || "INR",
            name: "StayEase",
            description: `Reservation ${activeBookingCode}`,
            prefill: { name: guestName, email: guestEmail, contact: guestPhone },
            handler: resolve,
            modal: { ondismiss: () => reject(new Error("Payment was cancelled. You can try again.")) },
            theme: { color: "#3395ff" },
          });
          checkout.open();
        });
        providerProof = {
          razorpayOrderId: checkoutResult.razorpay_order_id,
          razorpayPaymentId: checkoutResult.razorpay_payment_id,
          razorpaySignature: checkoutResult.razorpay_signature,
        };
      }

      // 2. Confirm payment and generate sequential bill
      const confirmPayload = {
        paymentId,
        ...providerProof,
        paymentMethod,
        hotelName,
        roomTypeName,
        guestName,
        guestEmail,
        guestPhone,
        checkInDate,
        checkOutDate,
        totalNights: nights,
        roomCount: rooms,
        subtotal: Math.round(activeTotal / 1.12),
        taxesAndFees,
        totalAmount: activeTotal,
      };

      const result = await api.confirmPaymentIntent(confirmPayload);

      // 3. Mark booking confirmed
      if (activeBookingId) {
        try {
          await api.confirmBooking(activeBookingId);
        } catch (confirmErr: any) {
          console.warn("Booking confirmation sync note:", confirmErr?.message);
        }
      }

      if (setBooking && ctxBooking) {
        setBooking({ ...ctxBooking, totalPrice: activeTotal });
      }

      // 4. Navigate directly to the generated sequential bill
      const billParam = result.billNumber ? `&invoice=${encodeURIComponent(result.billNumber)}` : "";
      router.push(`/booking/bill?code=${encodeURIComponent(activeBookingCode)}${billParam}`);
      navigationStarted = true;
    } catch (paymentError: any) {
      setError(paymentError instanceof Error ? paymentError.message : "Payment processing failed. Please try again.");
    } finally {
      if (!navigationStarted) {
        paymentInFlight.current = false;
        setProcessing(false);
      }
    }
  }

  async function checkPaymentLinkStatus() {
    if (!paymentLink || paymentInFlight.current) return;
    paymentInFlight.current = true;
    setProcessing(true);
    setError("");
    let navigationStarted = false;
    try {
      const result = await api.checkRazorpayPaymentLink(paymentLink.paymentId, paymentLink.paymentLinkId);
      if (!result.paid) {
        setError("Razorpay has not recorded a completed payment yet. Finish payment using the SMS link, then check again.");
        return;
      }
      const invoice = result.billNumber ? `&invoice=${encodeURIComponent(result.billNumber)}` : "";
      router.push(`/booking/bill?code=${encodeURIComponent(activeBookingCode)}${invoice}`);
      navigationStarted = true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check payment status. Please try again.");
    } finally {
      if (!navigationStarted) {
        paymentInFlight.current = false;
        setProcessing(false);
      }
    }
  }

  const subtotal = Math.round(totalPrice / 1.12);
  const canSubmitPayment = !loadingBooking && !error && Boolean(activeBookingId && activeBookingCode && activeTotal > 0);

  if (!userChecked) {
    return (
      <>
        <SiteHeader />
        <main className="mx-auto max-w-[800px] px-5 py-16 text-center">
          <div className="rounded-lg border border-line bg-white p-12 text-sm text-muted">
            Checking session…
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  if (!user) {
    const returnUrl = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/bookings";
    return (
      <>
        <SiteHeader />
        <main className="mx-auto max-w-[560px] px-5 py-16 text-center">
          <div className="rounded-xl border border-line bg-white p-8 shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f4f1] text-forest">
              <FigmaIcon name="lock" className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-charcoal">Sign in to complete payment</h1>
            <p className="mt-2 text-xs text-muted leading-relaxed">
              You are currently signed out. To secure your payment and access booking details, please sign in to your StayEase account.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href={`/auth/login?returnUrl=${encodeURIComponent(returnUrl)}`}
                className="w-full sm:w-auto rounded bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#344d40] transition-colors"
              >
                Sign in to continue
              </Link>
              <Link
                href="/auth/register"
                className="w-full sm:w-auto rounded border border-line bg-white px-4 py-2.5 text-xs font-semibold text-charcoal hover:bg-mist transition-colors"
              >
                Create account
              </Link>
            </div>
            <div className="mt-4">
              <Link href="/" className="text-xs text-muted hover:text-forest underline">
                Return to Explore
              </Link>
            </div>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  if (restaurantOrderId) {
    return <RestaurantOrderCheckout orderId={restaurantOrderId} />;
  }

  return (
    <>
      <SiteHeader />
      <div
        data-payment-checkout
        className="payment-checkout-bg relative isolate overflow-hidden border-y"
      >
      <div aria-hidden="true" className="payment-checkout-grid pointer-events-none absolute inset-0" />
      <div className="relative">
      <BookingStepper active={3} />
      <main className="mx-auto grid max-w-[1160px] gap-6 px-5 py-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:px-0">
        <div>
          <div className="payment-brand-banner mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-4 py-3 backdrop-blur sm:px-5">
            <div className="flex items-center gap-3">
              <span className="payment-shield-icon flex h-10 w-10 items-center justify-center rounded-xl"><FigmaIcon name="shield" className="h-5 w-5" /></span>
              <div><p className="payment-brand-title text-xs font-bold">Protected checkout</p><p className="payment-brand-copy mt-0.5 text-[10px]">Your payment details stay with the payment provider.</p></div>
            </div>
            {isDemoPaymentMode ? <span className="rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-800">LOCAL DEMO</span> : <div className="payment-provider-pill flex items-center gap-2 rounded-full px-3 py-1.5"><span className="payment-brand-copy text-[9px]">POWERED BY</span><RazorpayBrand compact /></div>}
          </div>
          <PageHeading
            title={bookingPaymentPolicy === "PAY_AT_PROPERTY" ? "Confirm your stay" : "Complete payment & confirm stay"}
            description={bookingPaymentPolicy === "PAY_AT_PROPERTY" ? "Your reservation is confirmed now. Pay the property during check-in." : "Select your preferred payment method below. An official sequential tax invoice will be generated upon confirmation."}
          />

          {bookingCode && (
            <div className="mt-3 flex items-center justify-between rounded bg-mist px-4 py-2 text-xs">
              <span>
                Paying for Reservation: <strong className="font-mono text-forest">{bookingCode}</strong>
              </span>
              <span className="rounded bg-butter px-2 py-0.5 text-[10px] font-semibold text-charcoal">
                {bookingPaymentPolicy === "PAY_AT_PROPERTY" ? "PAY AT PROPERTY" : "PENDING PAYMENT"}
              </span>
            </div>
          )}

          {bookingPaymentPolicy === "PAY_AT_PROPERTY" ? (
            <div role="status" className="mt-4 rounded-[4px] border border-forest/30 bg-mint p-4 text-[11px] text-forest">
              <strong>Pay at the property:</strong> confirm your reservation now and pay {formatPrice(totalPrice)} during check-in. No online payment is collected.
            </div>
          ) : isDemoPaymentMode ? (
            <div role="status" className="mt-4 rounded-[4px] border border-amber-300 bg-amber-50 p-4 text-[11px] text-amber-950">
              <strong>Local demo payment:</strong> clicking the button marks this reservation as paid for testing.
              No card is charged and no money is transferred.
            </div>
          ) : (
            <div className="payment-trust-panel mt-4 overflow-hidden rounded-xl p-4 text-[10px]">
              <p className="payment-trust-title flex items-center gap-2 font-semibold">
                <FigmaIcon name="lock" className="h-4 w-4" /> Payment handled by Razorpay hosted checkout.
              </p>
              <p className="payment-trust-copy mt-1 pl-6">
                Card and UPI credentials are entered in Razorpay Checkout and are not collected or stored by StayEase. Your tax invoice is issued after confirmation.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
                {["UPI", "Cards", "Netbanking", "Wallets"].map((method) => <span key={method} className="payment-method-chip rounded-md px-2.5 py-1 text-[9px] font-semibold">{method}</span>)}
                <span className="ml-auto"><RazorpayBrand compact /></span>
              </div>
            </div>
          )}

          <div className="mt-4"><BookingPolicyCard room={selectedRoom ? { ...selectedRoom, paymentPolicy: bookingPaymentPolicy } : { price: pricePerNight, cancellationPolicy: "FREE_24_HOURS", paymentPolicy: bookingPaymentPolicy }} checkInDate={checkInDate} checkOutDate={checkOutDate} roomCount={rooms} totalAmount={totalPrice} /></div>

          <form onSubmit={submitPayment}>
            <fieldset disabled={processing} aria-busy={processing} className="m-0 min-w-0 border-0 p-0">
            <Surface className="mt-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">{isDemoPaymentMode ? "Local Demo Checkout" : "Secure hosted checkout"}</h2>
                {!isDemoPaymentMode && <RazorpayBrand compact />}
              </div>

              {!isDemoPaymentMode && (
                <p className="mt-3 rounded bg-mist p-4 text-xs text-muted">
                  Choose card, UPI, or net banking inside Razorpay Checkout. StayEase does not collect or store your payment credentials.
                </p>
              )}

              {!isDemoPaymentMode && bookingPaymentPolicy === "PAY_NOW" && (
              <div className="payment-options-panel mt-4 rounded-xl p-4">
                  {!paymentLink ? (
                    <>
                      <p className="text-xs font-semibold">How would you like to pay?</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setPaymentFlow("checkout")}
                          aria-pressed={paymentFlow === "checkout"}
                          className={`rounded border px-3 py-3 text-left text-xs ${paymentFlow === "checkout" ? "border-forest bg-mint text-forest" : "border-line hover:bg-mist"}`}
                        >
                          <span className="block font-semibold">Pay now</span>
                          <span className="mt-1 block text-[10px] text-muted">Open secure Razorpay Checkout here.</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentFlow("sms_link")}
                          disabled={!guestPhone.trim()}
                          aria-pressed={paymentFlow === "sms_link"}
                          className={`rounded border px-3 py-3 text-left text-xs disabled:cursor-not-allowed disabled:opacity-50 ${paymentFlow === "sms_link" ? "border-forest bg-mint text-forest" : "border-line hover:bg-mist"}`}
                        >
                          <span className="block font-semibold">Send payment link by SMS</span>
                          <span className="mt-1 block text-[10px] text-muted">{guestPhone ? `Send to ${guestPhone}.` : "A guest mobile number is required."}</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div role="status" className="text-xs">
                      <p className="font-semibold text-forest">Payment link created for {formatPrice(paymentLink ? totalPrice : activeTotal)}.</p>
                      <p className="mt-1 text-muted">Razorpay SMS status: {paymentLink.smsStatus}. In Test Mode, open the link directly if no SMS arrives.</p>
                      <p className="mt-1 text-muted">This link expires with your room hold at {new Date(paymentLink.expiresAt).toLocaleString()}.</p>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <a href={paymentLink.shortUrl} target="_blank" rel="noreferrer" className="break-all font-medium text-forest underline">{paymentLink.shortUrl}</a>
                        <button type="button" onClick={() => void navigator.clipboard.writeText(paymentLink.shortUrl).catch(() => setError("Could not copy the payment link."))} className="rounded border border-line px-3 py-2 text-[10px] font-semibold">Copy link</button>
                      </div>
                      <Button type="button" loading={processing} onClick={checkPaymentLinkStatus} className="mt-4 w-full">
                        I&apos;ve paid — check payment status
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {false && !isDemoPaymentMode && (
                <>
              {/* Payment Methods Tabs */}
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {paymentMethods.filter((method) => bookingPaymentPolicy === "PAY_AT_PROPERTY" ? method.id === "Cash / Pay at Desk" : method.id !== "Cash / Pay at Desk").map((method) => {
                  const selected = method.id === paymentMethod;
                  return (
                    <button
                      type="button"
                      key={method.id}
                      onClick={() => {
                        setPaymentMethod(method.id);
                        if (setCtxMethod) setCtxMethod(method.id);
                      }}
                      aria-pressed={selected}
                      className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-[4px] border p-2 text-center text-[10px] transition-colors ${selected ? "border-forest bg-mint font-semibold text-forest shadow-sm" : "border-line text-muted hover:bg-mist"
                        }`}
                    >
                      <FigmaIcon name={method.icon} className="h-4 w-4" />
                      <span>{method.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="my-4 border-t border-line" />

              {/* Method 1: Credit / Debit Card */}
              {paymentMethod === "Credit / Debit card" && (
                <p className="rounded bg-mist p-4 text-xs text-muted">
                  Your card details are entered securely in Razorpay Checkout and are never stored by StayEase.
                </p>
              )}

              {/* Method 2: UPI */}
              {paymentMethod === "UPI" && (
                <div className="rounded-[4px] border border-line bg-mist/60 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-forest">Instant UPI Payment</h3>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQr(false)}
                        className={`rounded px-2.5 py-1 text-[10px] font-medium ${!showQr ? "bg-forest text-white" : "bg-white text-muted"}`}
                      >
                        UPI ID / VPA
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowQr(true)}
                        className={`rounded px-2.5 py-1 text-[10px] font-medium ${showQr ? "bg-forest text-white" : "bg-white text-muted"}`}
                      >
                        Scan QR Code
                      </button>
                    </div>
                  </div>

                  {!showQr ? (
                    <div className="mt-4">
                      <label className="block text-[11px] font-medium text-charcoal">
                        Enter UPI ID / VPA *
                        <input
                          type="text"
                          required={paymentMethod === "UPI" && !showQr}
                          placeholder="e.g. yourname@okhdfcbank"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          className="mt-1.5 w-full rounded border border-line bg-white px-3 py-2 text-xs"
                        />
                      </label>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] text-muted">
                        <span>Quick handles:</span>
                        {["@okhdfcbank", "@okicici", "@oksbi", "@paytm", "@ybl"].map((handle) => (
                          <button
                            type="button"
                            key={handle}
                            onClick={() => {
                              const base = upiId.split("@")[0] || "aarav";
                              setUpiId(`${base}${handle}`);
                            }}
                            className="rounded border border-line bg-white px-1.5 py-0.5 hover:bg-mist"
                          >
                            {handle}
                          </button>
                        ))}
                      </div>
                      <p className="mt-3 text-[10px] text-muted">
                        A payment collect request of ₹{totalPrice.toLocaleString("en-IN")} will be approved in your UPI app.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-col items-center justify-center p-4 text-center">
                      <div className="rounded-lg border border-line bg-white p-3 shadow-sm">
                        <QRCodeSVG
                          value={`upi://pay?pa=stayease@okhdfcbank&pn=StayEase%20Hotels&am=${totalPrice}&cu=INR&tn=Booking%20${bookingCode}`}
                          size={140}
                          level="M"
                        />
                      </div>
                      <p className="mt-3 text-xs font-semibold text-charcoal">Scan with any UPI App</p>
                      <p className="text-[10px] text-muted">Google Pay, PhonePe, Paytm, BHIM, CRED</p>
                    </div>
                  )}
                </div>
              )}

              {/* Method 3: Net Banking */}
              {paymentMethod === "Net Banking" && (
                <div className="rounded-[4px] border border-line bg-mist/60 p-4">
                  <h3 className="text-xs font-semibold text-forest">Select Your Bank</h3>
                  <p className="mt-1 text-[10px] text-muted">Choose your bank to initiate a secure Net Banking transaction.</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {popularBanks.map((bank) => (
                      <label
                        key={bank}
                        className={`flex cursor-pointer items-center gap-2 rounded border p-2.5 text-xs transition-colors ${selectedBank === bank ? "border-forest bg-mint font-medium text-forest" : "border-line bg-white text-charcoal"
                          }`}
                      >
                        <input
                          type="radio"
                          name="bank"
                          value={bank}
                          checked={selectedBank === bank}
                          onChange={(e) => setSelectedBank(e.target.value)}
                          className="accent-[#486958]"
                        />
                        <span>{bank}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Method 4: Cash / Pay at Desk */}
              {paymentMethod === "Cash / Pay at Desk" && (
                <div className="rounded-[4px] border border-forest/30 bg-mint/50 p-4 text-xs">
                  <h3 className="font-semibold text-forest flex items-center gap-1.5">
                    <BuildingIcon size={14} /> Pay at Hotel Front Desk
                  </h3>
                  <p className="mt-2 text-muted">
                    Your reservation will be held and guaranteed immediately. You can pay ₹{totalPrice.toLocaleString("en-IN")} via Cash, Card, or UPI upon arrival during check-in.
                  </p>
                  <p className="mt-2 font-medium text-forest">
                    ✓ Instant booking confirmation & tax invoice generated right away.
                  </p>
                </div>
              )}
                </>
              )}

              {/* Billing Summary Box */}
              <div className="mt-5 rounded border border-line bg-[#fafbfa] p-3 text-xs">
                <div className="flex justify-between text-muted">
                  <span>Room tariff ({nights} night{nights > 1 ? "s" : ""}, {rooms} room{rooms > 1 ? "s" : ""})</span>
                  <span>₹{subtotal.toLocaleString("en-IN")}</span>
                </div>
                <div className="mt-1 flex justify-between text-muted">
                  <span>Taxes & GST (12%)</span>
                  <span>₹{taxesAndFees.toLocaleString("en-IN")}</span>
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                  <span className="font-semibold text-charcoal">Total Amount Payable</span>
                  <strong className="text-lg font-bold text-forest">₹{totalPrice.toLocaleString("en-IN")}</strong>
                </div>
              </div>

              <Button type="submit" loading={processing} disabled={!canSubmitPayment || (paymentFlow === "sms_link" && Boolean(paymentLink))} className="mt-4 w-full">
                {processing
                  ? bookingPaymentPolicy === "PAY_AT_PROPERTY" ? "Confirming reservation…" : paymentFlow === "sms_link" ? "Creating payment link…" : "Processing Payment & Generating Bill…"
                  : bookingPaymentPolicy === "PAY_AT_PROPERTY"
                    ? "Confirm reservation · pay at property"
                    : isDemoPaymentMode
                    ? "Complete Demo Payment & Get Bill"
                    : paymentFlow === "sms_link" ? "Create & Send Payment Link" : `Pay ₹${totalPrice.toLocaleString("en-IN")} & Get Bill`}
                {!processing && <FigmaIcon name="lock" className="h-4 w-4" />}
              </Button>

              <p className="mt-3 text-center text-[10px] text-muted leading-relaxed">
                By confirming your reservation, you agree to StayEase&apos;s{" "}
                <Link href="/terms" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  Terms and Conditions
                </Link>
                ,{" "}
                <Link href="/terms#cancellation" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  Cancellation Policy
                </Link>
                , and{" "}
                <Link href="/privacy" target="_blank" className="font-semibold text-forest underline hover:text-[#2d4738]">
                  Privacy Policy
                </Link>
                . Sequential tax invoice is generated upon payment.
              </p>
            </Surface>
            </fieldset>
          </form>

          {error && <p role="alert" className="mt-3 rounded-[4px] bg-blush p-3 text-xs text-red-800">{error}</p>}

          <div className="mt-4 flex flex-wrap gap-2 text-[10px] text-[#345879]">
            <span className="rounded-full border border-[#d8e7f5] bg-white/80 px-3 py-1.5"><FigmaIcon name="shield" className="mr-1 h-3 w-3" /> Provider-hosted payment form</span>
            <span className="rounded-full border border-[#d8e7f5] bg-white/80 px-3 py-1.5"><FigmaIcon name="lock" className="mr-1 h-3 w-3" /> StayEase does not store card details</span>
          </div>

          <div className="mt-6">
            {canViewReservations ? (
              <Link href="/admin/reservations" aria-disabled={processing || undefined} tabIndex={processing ? -1 : undefined} onClick={(event) => { if (processing) event.preventDefault(); }} className={`text-xs font-semibold text-forest hover:underline ${processing ? "pointer-events-none opacity-50" : ""}`}>
                ← Return to Reservations Workspace
              </Link>
            ) : (
              <Link href="/booking/review" aria-disabled={processing || undefined} tabIndex={processing ? -1 : undefined} onClick={(event) => { if (processing) event.preventDefault(); }} className={`text-xs font-semibold text-forest hover:underline ${processing ? "pointer-events-none opacity-50" : ""}`}>
                ← Return to Review Details
              </Link>
            )}
          </div>
        </div>

        {/* Sidebar Summary Card */}
        <aside className="lg:sticky lg:top-24 lg:h-fit">
          <Surface className="p-5">
            <h3 className="text-sm font-semibold">Reservation Summary</h3>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <p className="text-[10px] text-muted">HOTEL</p>
                <p className="font-semibold text-charcoal">{hotelName}</p>
              </div>
              <div>
                <p className="text-[10px] text-muted">ROOM TYPE</p>
                <p className="font-medium text-charcoal">{roomTypeName}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-line pt-2 text-[11px]">
                <div>
                  <span className="text-muted block">Check-in:</span>
                  <span className="font-medium">{displayStayDate(checkInDate)}</span>
                </div>
                <div>
                  <span className="text-muted block">Check-out:</span>
                  <span className="font-medium">{displayStayDate(checkOutDate)}</span>
                </div>
              </div>
              <div className="border-t border-line pt-2">
                <p className="text-[10px] text-muted">PRIMARY GUEST</p>
                <p className="font-medium text-charcoal">{guestName}</p>
                <p className="text-[10px] text-muted">{guestEmail}</p>
                <p className="text-[10px] text-muted">{guestPhone}</p>
              </div>
            </div>
          </Surface>
        </aside>
      </main>
      </div>
      </div>
      <SiteFooter />
    </>
  );
}
