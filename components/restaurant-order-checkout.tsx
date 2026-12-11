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
      <Button type="submit" className="mt-5 w-full" loading={processing} disabled={!stripe || !elements}>Pay & place restaurant order</Button>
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
        if (!publishableKey && process.env.NEXT_PUBLIC_PAYMENT_MODE !== "demo") {
          setError("Stripe checkout is not configured. Set NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY before accepting live restaurant payments.");
          return;
        }
        const intent = await api.createRestaurantOrderPaymentIntent(orderId, paymentMethod);
        if (!active) return;
        setPaymentId(intent.paymentId);
        setClientSecret(intent.clientSecret);
        setDemoMode(intent.demoMode);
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

  const stripeOptions = useMemo(() => clientSecret ? ({ clientSecret, appearance: { theme: "stripe" as const } }) : undefined, [clientSecret]);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto min-h-[65vh] max-w-[760px] px-5 py-10">
        <Link href={reservation ? `/restaurants/reservations/${encodeURIComponent(reservation.id)}` : "/restaurants"} className="text-xs font-semibold text-forest underline">← Back to reservation</Link>
        <div className="mt-5">
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">SECURE RESTAURANT CHECKOUT</p>
          <h1 className="mt-2 text-2xl font-semibold">Pay for your order</h1>
          <p className="mt-2 text-xs text-muted">Payment is verified by the StayEase payment service before the order enters the restaurant queue.</p>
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
            ) : stripeOptions && stripePromise && clientSecret && paymentId ? (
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
