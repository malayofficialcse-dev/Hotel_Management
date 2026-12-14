import type { PublicRoom } from "@/lib/api-client";
import { formatPrice } from "@/lib/data";
import { Surface } from "@/components/ui";

export type CancellationPolicy = "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
export type PaymentPolicy = "PAY_NOW" | "PAY_AT_PROPERTY";

export function cancellationDeadline(checkInDate: string, policy: CancellationPolicy) {
  if (policy === "NON_REFUNDABLE" || !/^\d{4}-\d{2}-\d{2}$/.test(checkInDate)) return null;
  const deadline = new Date(`${checkInDate}T15:00:00+05:30`);
  deadline.setTime(deadline.getTime() - (policy === "FREE_48_HOURS" ? 48 : 24) * 60 * 60 * 1000);
  return deadline;
}

export function formatPolicyDeadline(deadline: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata", timeZoneName: "short",
  }).format(deadline);
}

export function BookingPolicyCard({
  room,
  checkInDate,
  checkOutDate,
  roomCount,
  totalAmount,
  compact = false,
  policySnapshot,
}: {
  room?: Pick<PublicRoom, "price" | "cancellationPolicy" | "paymentPolicy"> | null;
  checkInDate: string;
  checkOutDate: string;
  roomCount: number;
  totalAmount?: number;
  compact?: boolean;
  policySnapshot?: { cancellationPolicy?: CancellationPolicy; paymentPolicy?: PaymentPolicy; cancellationDeadline?: string | null; roomPricePerNight?: number };
}) {
  const cancellationPolicy = policySnapshot?.cancellationPolicy || room?.cancellationPolicy || "FREE_24_HOURS";
  const paymentPolicy = policySnapshot?.paymentPolicy || room?.paymentPolicy || "PAY_NOW";
  const deadline = policySnapshot?.cancellationDeadline
    ? new Date(policySnapshot.cancellationDeadline)
    : cancellationDeadline(checkInDate, cancellationPolicy);
  const nights = Math.max(1, (Date.parse(`${checkOutDate}T00:00:00Z`) - Date.parse(`${checkInDate}T00:00:00Z`)) / 86_400_000 || 1);
  const roomPrice = policySnapshot?.roomPricePerNight ?? room?.price ?? 0;
  const estimatedTotal = totalAmount ?? Math.round(roomCount * nights * roomPrice * 1.12);
  const oneNightCharge = Math.round(roomCount * roomPrice * 1.12);
  const refundAfterDeadline = cancellationPolicy === "NON_REFUNDABLE" ? 0 : Math.max(0, estimatedTotal - oneNightCharge);
  const cancellationText = cancellationPolicy === "NON_REFUNDABLE"
    ? "This rate is non-refundable. No refund is due if you cancel."
    : `Free cancellation until ${deadline ? formatPolicyDeadline(deadline) : "24 hours before check-in"}. After that, one night (${formatPrice(oneNightCharge)}) is retained and the remaining ${formatPrice(refundAfterDeadline)} is refunded.`;

  return (
    <Surface className={compact ? "bg-mint/60 p-3" : "bg-mint/60 p-5"}>
      <h2 className="text-sm font-semibold">Cancellation, payment &amp; stay rules</h2>
      <dl className="mt-3 grid gap-3 text-[10px] leading-5 sm:grid-cols-2">
        <div><dt className="font-semibold">Cancellation and refund</dt><dd className="text-muted">{cancellationText}</dd></div>
        <div><dt className="font-semibold">Payment timing</dt><dd className="text-muted">{paymentPolicy === "PAY_AT_PROPERTY" ? `Your reservation is confirmed now. Pay ${formatPrice(estimatedTotal)} at the property during check-in.` : `Pay ${formatPrice(estimatedTotal)} online before your booking is confirmed.`}</dd></div>
        <div><dt className="font-semibold">Check-in</dt><dd className="text-muted">From 3:00 PM IST on {formatStayDate(checkInDate)}. Government photo ID may be requested.</dd></div>
        <div><dt className="font-semibold">Check-out</dt><dd className="text-muted">By 11:00 AM IST on {formatStayDate(checkOutDate)}. Late check-out depends on availability.</dd></div>
      </dl>
    </Surface>
  );
}

function formatStayDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "your selected date" : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
