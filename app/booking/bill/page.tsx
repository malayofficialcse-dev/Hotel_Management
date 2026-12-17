"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { api, AdminPayment, type UserSession } from "@/lib/api-client";
import { getEffectivePermissions } from "@/lib/rbac";
import { FigmaIcon } from "@/components/figma-icon";
import { PrinterIcon } from "@/components/icons";

interface BillData {
  billNumber: string;
  invoiceKind?: string;
  invoiceDate: string;
  transactionId: string;
  paymentMethod: string;
  hotelName: string;
  roomTypeName: string;
  guestName: string;
  guestEmail: string;
  bookingUserId?: string;
  guestPhone: string;
  checkInDate: string;
  checkOutDate: string;
  totalNights: number;
  roomCount: number;
  roomPricePerNight: number;
  subtotal: number;
  taxesAndFees: number;
  totalAmount: number;
  status: string;
  isDemoPayment: boolean;
}

function formatStayDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default function BillPage() {
  const [bookingCode, setBookingCode] = useState("");
  const [invoiceParam, setInvoiceParam] = useState("");
  const [bill, setBill] = useState<BillData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [userChecked, setUserChecked] = useState(false);
  const [user, setUser] = useState<UserSession | null>(null);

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
    user && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")
  );
  const canViewReservations = Boolean(
    user && (isSuperAdmin || effectivePerms?.reservations?.view)
  );
  const canViewPayments = Boolean(
    user && (isSuperAdmin || effectivePerms?.payments?.view)
  );

  const isAuthorized = Boolean(
    isSuperAdmin ||
    canViewReservations ||
    canViewPayments ||
    (user && bill && bill.bookingUserId === user.id)
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code") || params.get("bookingCode") || "";
    const inv = params.get("invoice") || "";
    setBookingCode(code);
    setInvoiceParam(inv);

    if (!code) {
      setError("No booking code specified in the URL.");
      setLoading(false);
      return;
    }

    async function loadData() {
      try {
        // First try to load the payment record which contains the generated bill
        let paymentData: AdminPayment | null = null;
        try {
          paymentData = await api.getPaymentByBookingCode(code, inv || undefined);
        } catch {
          // ignore error if not found in payments yet
        }

        if (inv && (!paymentData || (paymentData.metadata?.billNumber !== inv && paymentData.metadata?.invoiceNumber !== inv))) {
          throw new Error("This invoice could not be found for the selected booking.");
        }

        // Also fetch the booking record
        let bookingData: any = null;
        try {
          bookingData = await api.getBookingByCode(code);
        } catch {
          // ignore
        }

        const meta = (paymentData?.metadata as any) || {};

        // Extract or derive bill number
        const year = new Date().getFullYear();
        let hotelShort = "HTL";
        if (code.includes("/")) {
          hotelShort = code.split("/")[0];
        } else if (bookingData?.hotel_name) {
          const words = bookingData.hotel_name.trim().split(/[\s-_]+/);
          hotelShort = words.length > 1 ? words.map((w: string) => w[0]).join("").toUpperCase().slice(0, 4) : bookingData.hotel_name.slice(0, 3).toUpperCase();
        }

        const billNumber =
          meta.billNumber ||
          meta.invoiceNumber ||
          `${hotelShort}/BILL/${year}/0001`;

        const total = meta.totalAmount ?? paymentData?.amount ?? bookingData?.total_price ?? 0;
        const nights = meta.totalNights || bookingData?.total_nights || 1;
        const rooms = meta.roomCount || bookingData?.room_count || 1;
        const pricePerNight = bookingData?.room_price_per_night || Math.round((total / 1.12) / (nights * rooms));
        const subtotal = meta.subtotal ?? (bookingData && !meta.invoiceKind ? bookingData.room_price_per_night * nights * rooms : Math.round(total / 1.12));
        const taxes = meta.taxesAndFees ?? (bookingData && !meta.invoiceKind ? bookingData.taxes_and_fees : (total - subtotal));

        setBill({
          billNumber,
          invoiceKind: meta.invoiceKind || meta.invoiceSnapshot?.kind,
          invoiceDate: meta.invoiceDate ? new Date(meta.invoiceDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
          transactionId: meta.transactionId || paymentData?.id || `TXN-${year}-${Date.now().toString(36).toUpperCase()}`,
          paymentMethod: paymentData?.paymentMethod || meta.paymentMethod || "Online Payment",
          hotelName: bookingData?.hotel_name || meta.hotelName || "StayEase Luxury Hotel & Resort",
          roomTypeName: bookingData?.room_type_name || meta.roomTypeName || "Deluxe Suite",
          guestName: bookingData ? `${bookingData.guest_first_name} ${bookingData.guest_last_name}`.trim() : meta.guestName || "Valued Guest",
          guestEmail: bookingData?.guest_email || meta.guestEmail || "guest@stayease.com",
          bookingUserId: bookingData?.user_id,
          guestPhone: bookingData?.guest_phone || meta.guestPhone || "+91 9876543210",
          checkInDate: formatStayDate(meta.checkInDate || bookingData?.check_in_date),
          checkOutDate: formatStayDate(meta.checkOutDate || bookingData?.check_out_date),
          totalNights: nights,
          roomCount: rooms,
          roomPricePerNight: pricePerNight,
          subtotal,
          taxesAndFees: taxes,
          totalAmount: total,
          status: paymentData?.status === "SUCCESS" || bookingData?.status === "CONFIRMED" ? "PAID" : (bookingData?.status || "CONFIRMED"),
          isDemoPayment: paymentData?.provider === "DEMO" || meta.paymentMode === "DEMO",
        });
      } catch (err: any) {
        setError(err.message || "Failed to load bill information.");
      } finally {
        setLoading(false);
      }
    }

    void loadData();
  }, []);

  if (!userChecked) {
    return (
      <>
        <div className="print:hidden">
          <SiteHeader />
        </div>
        <main className="mx-auto max-w-[880px] px-4 py-16 text-center">
          <div className="rounded-lg border border-line bg-white p-12 text-sm text-muted">
            Checking session…
          </div>
        </main>
        <div className="print:hidden">
          <SiteFooter />
        </div>
      </>
    );
  }

  if (!user) {
    const returnUrl = typeof window !== "undefined" ? window.location.pathname + window.location.search : "/booking/bill";
    return (
      <>
        <div className="print:hidden">
          <SiteHeader />
        </div>
        <main className="mx-auto max-w-[560px] px-4 py-16 text-center">
          <div className="rounded-xl border border-line bg-white p-8 shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f4f1] text-forest">
              <FigmaIcon name="lock" className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-charcoal">Sign in to view invoice</h1>
            <p className="mt-2 text-xs text-muted leading-relaxed">
              You are currently signed out. For guest privacy and security, booking details and tax invoices can only be accessed while signed in to an authorized account.
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href={`/auth/login?returnUrl=${encodeURIComponent(returnUrl)}`}
                className="w-full sm:w-auto rounded bg-forest px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#344d40] transition-colors"
              >
                Sign in to view bill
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
        <div className="print:hidden">
          <SiteFooter />
        </div>
      </>
    );
  }

  if (bill && !isAuthorized) {
    return (
      <>
        <div className="print:hidden">
          <SiteHeader />
        </div>
        <main className="mx-auto max-w-[560px] px-4 py-16 text-center">
          <div className="rounded-xl border border-red-200 bg-red-50/50 p-8 shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-700">
              <FigmaIcon name="shield" className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-charcoal">Access Restricted</h1>
            <p className="mt-2 text-xs text-muted leading-relaxed">
              This tax invoice belongs to another reservation. You can only view invoices linked to your account.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                href="/bookings"
                className="rounded bg-forest px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#344d40]"
              >
                My Bookings
              </Link>
              <Link
                href="/"
                className="rounded border border-line bg-white px-4 py-2 text-xs font-semibold text-charcoal hover:bg-mist"
              >
                Return to Explore
              </Link>
            </div>
          </div>
        </main>
        <div className="print:hidden">
          <SiteFooter />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="print:hidden">
        <SiteHeader />
      </div>

      <main className="mx-auto max-w-[880px] px-4 py-8 text-black print:p-0 print:m-0 print:max-w-full">
        {/* Top Control Bar (Hidden when printing) */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-[#f8faf8] p-4 print:hidden">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest text-white text-sm font-bold">✓</span>
            <div>
              <p className="text-sm font-semibold text-forest">
                {bill?.isDemoPayment ? "Local Demo Payment Complete" : bill?.invoiceKind === "RESERVATION_UPDATE" ? "Reservation Update Invoice & Payment Receipt" : "Invoice & Payment Receipt Ready"}
              </p>
              <p className="text-[11px] text-muted">
                {bill?.isDemoPayment
                  ? `Demo receipt for local testing; no money was transferred. Reservation #${bookingCode}`
                  : `Official sequential tax invoice for reservation #${bookingCode}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              type="button"
              className="flex items-center gap-1.5 rounded bg-forest px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#344d40]"
            >
              <PrinterIcon size={14} />
              <span>Print / Save PDF</span>
            </button>
            {canViewReservations && (
              <Link
                href="/admin/reservations"
                className="rounded border border-line bg-white px-3 py-2 text-xs font-medium text-forest hover:bg-mist"
              >
                Admin Reservations →
              </Link>
            )}
            {canViewPayments && (
              <Link
                href="/admin/payments"
                className="rounded border border-line bg-white px-3 py-2 text-xs font-medium text-forest hover:bg-mist"
              >
                All Payments →
              </Link>
            )}
          </div>
        </div>

        {loading ? (
          <div className="rounded-lg border border-line bg-white p-12 text-center text-sm text-muted">
            Generating tax invoice and loading payment details…
          </div>
        ) : error && !bill ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center text-sm text-red-700">
            {error}
            <div className="mt-4">
              {canViewReservations ? (
                <Link href="/admin/reservations" className="text-xs font-semibold underline">
                  Return to Reservations
                </Link>
              ) : (
                <Link href="/" className="text-xs font-semibold underline">
                  Return to Home
                </Link>
              )}
            </div>
          </div>
        ) : bill ? (
          /* Printable Tax Invoice Container */
          <div className="rounded-lg border border-line bg-white p-8 shadow-sm print:border-none print:p-0 print:shadow-none">
            {/* Header: Hotel brand & Invoice details */}
            <div className="flex flex-col justify-between border-b border-line pb-6 sm:flex-row sm:items-start">
              <div>
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded bg-forest text-white font-bold text-lg">
                    S
                  </div>
                  <span className="text-xl font-bold tracking-tight text-forest">StayEase</span>
                </div>
                <h1 className="mt-3 text-lg font-bold text-charcoal">{bill.hotelName}</h1>
                <p className="text-xs text-muted">
                  {bill.isDemoPayment ? "DEMO RECEIPT — NOT A TAX INVOICE" : "Official Tax Invoice & Hospitality Bill"}
                </p>
                <p className="mt-1 text-[11px] text-muted">Candolim Beach Road, North Goa, Goa 403515</p>
                <p className="text-[11px] text-muted">GSTIN: 30AABCS1429B1Z8 · Contact: billing@stayease.com</p>
              </div>

              <div className="mt-4 text-left sm:mt-0 sm:text-right">
                <span className="inline-block rounded bg-[#e7f3ec] px-3 py-1 text-xs font-bold text-forest">
                  STATUS: {bill.status}
                </span>
                <div className="mt-3 text-xs">
                  <p className="font-semibold text-muted">INVOICE NUMBER</p>
                  <p className="text-sm font-mono font-bold text-charcoal">{bill.billNumber}</p>
                </div>
                <div className="mt-2 text-xs">
                  <p className="text-muted">BOOKING REFERENCE</p>
                  <p className="font-mono font-semibold text-charcoal">{bookingCode}</p>
                </div>
                <div className="mt-2 text-xs">
                  <p className="text-muted">DATE OF ISSUE</p>
                  <p className="font-medium text-charcoal">{bill.invoiceDate}</p>
                </div>
              </div>
            </div>

            {/* Billed To and Stay Details Grid */}
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div className="rounded border border-line bg-mist/50 p-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-muted">Billed To (Guest Details)</h2>
                <p className="mt-2 text-sm font-semibold text-charcoal">{bill.guestName}</p>
                <p className="mt-1 text-xs text-muted">Email: {bill.guestEmail}</p>
                <p className="mt-0.5 text-xs text-muted">Phone: {bill.guestPhone}</p>
              </div>

              <div className="rounded border border-line bg-mist/50 p-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-muted">Reservation Details</h2>
                <p className="mt-2 text-sm font-semibold text-charcoal">{bill.roomTypeName}</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-muted">Check-in:</span>
                    <p className="font-medium">{bill.checkInDate}</p>
                  </div>
                  <div>
                    <span className="text-muted">Check-out:</span>
                    <p className="font-medium">{bill.checkOutDate}</p>
                  </div>
                  <div>
                    <span className="text-muted">Duration:</span>
                    <p className="font-medium">{bill.totalNights} Night{bill.totalNights > 1 ? "s" : ""}</p>
                  </div>
                  <div>
                    <span className="text-muted">Rooms:</span>
                    <p className="font-medium">{bill.roomCount} Room{bill.roomCount > 1 ? "s" : ""}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Itemized Charges Table */}
            <div className="mt-6">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-mist text-muted">
                    <th className="py-2.5 px-3 font-semibold">DESCRIPTION</th>
                    <th className="py-2.5 px-3 text-center font-semibold">RATE / NIGHT</th>
                    <th className="py-2.5 px-3 text-center font-semibold">NIGHTS × ROOMS</th>
                    <th className="py-2.5 px-3 text-right font-semibold">AMOUNT (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  <tr>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-charcoal">{bill.invoiceKind === "RESERVATION_UPDATE" ? "Additional reservation payment" : `${bill.roomTypeName} Accommodation`}</p>
                      <p className="text-[11px] text-muted">{bill.invoiceKind === "RESERVATION_UPDATE" ? "Separate charge for this reservation update" : "Standard hospitality room tariff"}</p>
                    </td>
                    <td className="py-3 px-3 text-center">₹{bill.roomPricePerNight.toLocaleString("en-IN")}</td>
                    <td className="py-3 px-3 text-center">{bill.invoiceKind === "RESERVATION_UPDATE" ? "Update charge" : `${bill.totalNights} × ${bill.roomCount}`}</td>
                    <td className="py-3 px-3 text-right font-medium">₹{bill.subtotal.toLocaleString("en-IN")}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 text-muted">Central GST (CGST @ 6%)</td>
                    <td className="py-2.5 px-3 text-center text-muted">—</td>
                    <td className="py-2.5 px-3 text-center text-muted">6%</td>
                    <td className="py-2.5 px-3 text-right text-muted">₹{(bill.taxesAndFees / 2).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 text-muted">State GST (SGST @ 6%)</td>
                    <td className="py-2.5 px-3 text-center text-muted">—</td>
                    <td className="py-2.5 px-3 text-center text-muted">6%</td>
                    <td className="py-2.5 px-3 text-right text-muted">₹{(bill.taxesAndFees / 2).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-charcoal">
                    <td colSpan={3} className="py-3 px-3 text-right font-bold text-sm">TOTAL AMOUNT PAID:</td>
                    <td className="py-3 px-3 text-right font-bold text-base text-forest">₹{bill.totalAmount.toLocaleString("en-IN")}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Payment & Transaction Settlement */}
            <div className="mt-6 rounded border border-line p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Payment & Settlement Information</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3 text-xs">
                <div>
                  <span className="text-muted block">Payment Method:</span>
                  <span className="font-semibold text-charcoal">{bill.paymentMethod}</span>
                </div>
                <div>
                  <span className="text-muted block">Transaction ID:</span>
                  <span className="font-mono text-charcoal">{bill.transactionId}</span>
                </div>
                <div>
                  <span className="text-muted block">Settlement Status:</span>
                  <span className="font-semibold text-forest">Completed (Full Settlement)</span>
                </div>
              </div>
            </div>

            {/* Terms and Footer Notice */}
            <div className="mt-8 border-t border-line pt-4 text-[10px] text-muted">
              <p>This is a computer-generated tax invoice issued by StayEase Hotel Management System. No physical signature is required.</p>
              <p className="mt-1">For cancellation, refunds, or billing inquiries, please contact hotel front desk or email support@stayease.com quoting booking reference {bookingCode}.</p>
            </div>
          </div>
        ) : null}
      </main>

      <div className="print:hidden">
        <SiteFooter />
      </div>
    </>
  );
}

