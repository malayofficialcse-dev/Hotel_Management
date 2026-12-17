"use client";

import Link from "next/link";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button, Surface } from "@/components/ui";
import { api, type DiningOrder, type DiningReservation, type Restaurant } from "@/lib/api-client";
import { loadRazorpayCheckout, type RazorpayCheckoutResult } from "@/lib/razorpay";

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || "";
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;

function StripeOrderPayment({
  paymentId,
  order,
  paymentMethod,
  processing,
  onError,
  onProcessing,
}: {
  paymentId: string;
  order: DiningOrder;
  paymentMethod: string;
  processing: boolean;
  onError: (message: string) => void;
  onProcessing: (value: boolean) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements) return;
    onProcessing(true);
    onError("");
    const result = await stripe.confirmPayment({ elements, redirect: "if_required" });
    if (result.error) {
      onError(result.error.message || "Payment could not be completed.");
      onProcessing(false);
      return;
    }
    if (result.paymentIntent?.status !== "succeeded") {
      onError("Payment is not complete yet. Please finish the payment method confirmation.");
      onProcessing(false);
      return;
    }
    try {
      const confirmed = await api.confirmRestaurantOrderPayment({ paymentId, paymentMethod });
      router.push(confirmed.receiptUrl || `/restaurants/reservations/${encodeURIComponent(order.reservation_id)}?paid=${encodeURIComponent(order.order_code)}`);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "The payment was processed but the order could not be updated. Retry confirmation.");
      onProcessing(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mt-4">
      <PaymentElement options={{ layout: "tabs" }} />
      <Button type="submit" className="mt-5 w-full" loading={processing} disabled={!stripe || !elements}>Complete payment</Button>
    </form>
  );
}

export function RestaurantOrderCheckout({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [order, setOrder] = useState<DiningOrder | null>(null);
  const [reservation, setReservation] = useState<DiningReservation | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [paymentId, setPaymentId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [paymentProvider, setPaymentProvider] = useState("");
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [razorpayOrderId, setRazorpayOrderId] = useState("");
  const [razorpayKeyId, setRazorpayKeyId] = useState("");
  const [demoMode, setDemoMode] = useState(false);
  const paymentMethod = "Online payment";
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function prepare() {
      try {
        const diningOrder = await api.getDiningOrder(orderId);
        const [reservationRecord, restaurantRecord] = await Promise.all([
          api.getDiningReservation(diningOrder.reservation_id),
          api.getRestaurantById(diningOrder.restaurant_id),
        ]);
        if (!active) return;
        setOrder(diningOrder);
        setReservation(reservationRecord);
        setRestaurant(restaurantRecord);
        const intent = await api.createRestaurantOrderPaymentIntent(orderId, paymentMethod);
        if (!active) return;
        setPaymentId(intent.paymentId);
        setClientSecret(intent.clientSecret);
        setPaymentAmount(Number(intent.amount));
        setDemoMode(intent.demoMode);
        setPaymentProvider(intent.provider || (intent.demoMode ? "DEMO" : ""));
        setRazorpayOrderId(intent.razorpayOrderId || "");
        setRazorpayKeyId(intent.razorpayKeyId || "");
        if (!intent.demoMode && intent.provider === "STRIPE" && !publishableKey) {
          setError("Stripe checkout is not configured. Set NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY before accepting Stripe payments.");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not prepare restaurant checkout.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void prepare();
    return () => { active = false; };
  }, [orderId]);

  async function confirmDemoPayment() {
    if (!paymentId) return;
    setProcessing(true);
    setError("");
    try {
      const result = await api.confirmRestaurantOrderPayment({ paymentId, paymentMethod: "Local demo payment" });
      router.push(result.receiptUrl || `/restaurants/reservations/${encodeURIComponent(order?.reservation_id || "")}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not confirm the demo payment.");
      setProcessing(false);
    }
  }

  async function payWithRazorpay() {
    if (!order || !paymentId || !razorpayOrderId || !razorpayKeyId || paymentAmount <= 0) return;
    setProcessing(true);
    setError("");
    try {
      await loadRazorpayCheckout();
      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable. Please try again.");
      const proof = await new Promise<RazorpayCheckoutResult>((resolve, reject) => {
        const checkout = new window.Razorpay!({
          key: razorpayKeyId,
          order_id: razorpayOrderId,
          amount: Math.round(paymentAmount * 100),
          currency: "INR",
          name: "StayEase",
          description: `Restaurant order ${order.order_code}`,
          prefill: {
            name: reservation?.guest_name || "",
            email: reservation?.guest_email || "",
            contact: reservation?.guest_phone || "",
          },
          notes: { order_code: order.order_code, purpose: "restaurant_order" },
          handler: resolve,
          modal: { ondismiss: () => reject(new Error("Payment was cancelled. Your order is still unpaid.")) },
          theme: { color: "#3395ff" },
        });
        checkout.open();
      });
      if (proof.razorpay_order_id !== razorpayOrderId || !proof.razorpay_payment_id || !proof.razorpay_signature) {
        throw new Error("Razorpay returned incomplete payment verification details. Please contact support before retrying.");
      }
      const confirmed = await api.confirmRestaurantOrderPayment({
        paymentId,
        paymentMethod: "Razorpay Checkout",
        razorpayOrderId: proof.razorpay_order_id,
        razorpayPaymentId: proof.razorpay_payment_id,
        razorpaySignature: proof.razorpay_signature,
      });
      router.push(confirmed.receiptUrl || `/restaurants/reservations/${encodeURIComponent(order.reservation_id)}?paid=${encodeURIComponent(order.order_code)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Restaurant payment could not be completed. Please retry.");
      setProcessing(false);
    }
  }

  const stripeOptions = useMemo(() => clientSecret ? ({ clientSecret, appearance: { theme: "stripe" as const } }) : undefined, [clientSecret]);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] max-w-[760px] px-5 py-10">
        <Link href={reservation ? `/restaurants/reservations/${encodeURIComponent(reservation.id)}` : "/restaurants"} className="text-xs font-semibold text-forest underline">← Back to reservation</Link>
        <div className="mt-5">
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">SECURE RESTAURANT CHECKOUT</p>
          <h1 className="mt-2 text-2xl font-semibold">Pay for your order</h1>
          <p className="mt-2 text-xs text-muted">Your order is already with the restaurant. Payment is available after staff marks it served.</p>
        </div>
        {loading && <Surface className="mt-5 p-5 text-sm text-muted">Preparing secure checkout…</Surface>}
        {!loading && order && (
          <Surface className="mt-5 p-5">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div><h2 className="text-sm font-semibold">{restaurant?.name || "Restaurant order"}</h2><p className="mt-1 text-[10px] text-muted">{order.order_code} · Table {reservation?.table_number || "—"}</p></div>
              <span className="rounded-full bg-butter px-2.5 py-1 text-[9px] font-bold">{order.status.replaceAll("_", " ")}</span>
            </div>
            <div className="mt-4 space-y-2">
              {order.items.map((item) => <div key={`${item.menuItemId}-${item.name}`} className="flex justify-between gap-3 text-xs"><span>{item.quantity} × {item.name}</span><span>{`₹${Number(item.lineTotal).toLocaleString("en-IN")}`}</span></div>)}
            </div>
            <div className="mt-4 flex justify-between border-t border-line pt-3 text-sm font-bold"><span>Total payable</span><span className="text-forest">₹{Number(order.total).toLocaleString("en-IN")}</span></div>

            {demoMode ? (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-[10px] leading-5 text-amber-950">
                <strong>Local demo payment:</strong> this confirms an order for testing only. No card is charged and no money is transferred.
                <Button type="button" className="mt-3 w-full" loading={processing} onClick={() => void confirmDemoPayment()}>Complete demo payment</Button>
              </div>
            ) : paymentProvider === "RAZORPAY" && razorpayOrderId && razorpayKeyId && paymentId ? (
              <div className="mt-5">
                <div className="rounded-xl border border-[#cfe1f6] bg-[#f2f8ff] p-4 text-[10px] text-slate-700">
                  <p className="font-semibold text-[#193b68]">Pay securely with Razorpay</p>
                  <p className="mt-1">Choose UPI, card, net banking, or wallet in Razorpay&apos;s hosted checkout. StayEase does not collect card or banking credentials.</p>
                </div>
                {error && <p role="alert" className="mt-3 rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
                <Button type="button" className="mt-4 w-full" loading={processing} onClick={() => void payWithRazorpay()}>
                  {processing ? "Opening Razorpay Checkout…" : `Pay ₹${paymentAmount.toLocaleString("en-IN")} with Razorpay`}
                </Button>
              </div>
            ) : paymentProvider === "STRIPE" && stripeOptions && stripePromise && clientSecret && paymentId ? (
              <div className="mt-5">
                {error && <p role="alert" className="mb-3 rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
                <Elements stripe={stripePromise} options={stripeOptions}>
                  <StripeOrderPayment
                    paymentId={paymentId}
                    order={order}
                    paymentMethod={paymentMethod}
                    processing={processing}
                    onError={setError}
                    onProcessing={setProcessing}
                  />
                </Elements>
                {processing && <p role="status" className="mt-3 text-center text-[10px] text-muted">Verifying payment and confirming your order…</p>}
              </div>
            ) : !error ? (
              <p role="alert" className="mt-4 text-xs text-red-700">Payment could not be initialized.</p>
            ) : null}
          </Surface>
        )}
        {error && !demoMode && <p role="alert" className="mt-4 rounded-lg bg-blush p-4 text-xs text-red-800">{error}</p>}
      </main>
      <SiteFooter />
    </>
  );
}
