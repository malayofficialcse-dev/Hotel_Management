import nodemailer from "npm:nodemailer@^6.10.1";
import QRCode from "npm:qrcode@1.5.4";

const frontendUrl = (Deno.env.get("FRONTEND_URL") || "http://localhost:3000").replace(/\/$/, "");
const smtpConfigured = Boolean(Deno.env.get("SMTP_USER") && Deno.env.get("SMTP_PASS") && Deno.env.get("MAIL_FROM"));
const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
      port: Number(Deno.env.get("SMTP_PORT") || 465),
      secure: Deno.env.get("SMTP_SECURE") !== "false",
      auth: { user: Deno.env.get("SMTP_USER"), pass: Deno.env.get("SMTP_PASS") },
    })
  : null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function money(value, currency = "INR") {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "-";
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function displayDate(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(parsed);
}

const palette = { forest: "#173f35", deep: "#102d27", mint: "#dcebe3", cream: "#f6f7f3", gold: "#c29a54", ink: "#202923", muted: "#68746d", line: "#e3e9e4", white: "#ffffff" };

function emailShell({ preheader, eyebrow, title, intro, content, actionUrl, actionLabel = "View details", qrImageCid }) {
  const safeAction = actionUrl && /^https?:\/\//i.test(actionUrl) ? actionUrl : "";
  const button = safeAction
    ? `<tr><td style="padding:8px 34px 30px"><a href="${escapeHtml(safeAction)}" style="display:inline-block;background:${palette.forest};color:#fff;text-decoration:none;font-size:14px;font-weight:700;padding:13px 22px;border-radius:7px">${escapeHtml(actionLabel)} &rarr;</a></td></tr>`
    : "";
  return `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"></head><body style="margin:0;padding:0;background:${palette.cream};font-family:Arial,Helvetica,sans-serif;color:${palette.ink}"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader || intro)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${palette.cream};padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:680px;background:${palette.white};border:1px solid ${palette.line};border-radius:12px;overflow:hidden"><tr><td style="background:${palette.deep};padding:22px 34px"><table role="presentation" width="100%"><tr><td><span style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;background:${palette.mint};border-radius:8px;color:${palette.forest};font-weight:800;font-size:19px">S</span><span style="vertical-align:middle;margin-left:10px;color:#fff;font-size:21px;font-weight:700;letter-spacing:-.4px">StayEase</span></td><td align="right" style="color:#cbd9d1;font-size:10px;letter-spacing:1.5px">STAYS &middot; DINING &middot; EXPERIENCES</td></tr></table></td></tr><tr><td style="padding:30px 34px 8px"><div style="font-size:10px;font-weight:700;letter-spacing:1.6px;color:${palette.gold};text-transform:uppercase">${escapeHtml(eyebrow)}</div><h1 style="margin:9px 0 10px;font-size:25px;line-height:1.25;color:${palette.deep}">${escapeHtml(title)}</h1><p style="margin:0;color:${palette.muted};font-size:14px;line-height:1.7">${escapeHtml(intro)}</p></td></tr>${content}${qrImageCid ? `<tr><td align="center" style="padding:16px 34px 28px"><p style="margin:0 0 10px;color:${palette.forest};font-size:13px;font-weight:700">Your check-in QR code</p><img src="cid:${qrImageCid}" alt="StayEase check-in QR code" width="180" height="180" style="display:block;width:180px;height:180px;border:1px solid ${palette.line};padding:8px;border-radius:8px"/><p style="margin:10px 0 0;color:${palette.muted};font-size:11px">Show this code to staff when you arrive.</p></td></tr>` : ""}${button}<tr><td style="padding:0 34px 24px"><div style="border-top:1px solid ${palette.line};padding-top:17px;color:${palette.muted};font-size:11px;line-height:1.7">This message was sent by StayEase regarding your reservation or payment. Keep it for your records.<br><span style="color:${palette.forest};font-weight:700">StayEase Guest Support</span> &middot; <a href="mailto:billing@stayease.com" style="color:${palette.forest}">billing@stayease.com</a></div></td></tr></table><div style="padding:15px 8px;color:#89938d;font-size:10px;text-align:center">&copy; ${new Date().getFullYear()} StayEase &middot; Thoughtful stays, made simple</div></td></tr></table></body></html>`;
}

function detailSection(leftTitle, leftRows, rightTitle, rightRows) {
  const card = (title, rows) => {
    const detailRows = rows.filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([label, value]) => `<tr><td style="padding:7px 0;color:${palette.muted};font-size:12px">${escapeHtml(label)}</td><td align="right" style="padding:7px 0;color:${palette.ink};font-size:12px;font-weight:700">${escapeHtml(value)}</td></tr>`).join("");
    return `<td valign="top" width="50%" style="padding:0 6px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${palette.cream};border:1px solid ${palette.line};border-radius:8px;padding:12px 14px"><tr><td colspan="2" style="padding:0 0 7px;color:${palette.forest};font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase">${escapeHtml(title)}</td></tr>${detailRows}</table></td>`;
  };
  return `<tr><td style="padding:17px 28px 6px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${card(leftTitle, leftRows)}${card(rightTitle, rightRows)}</tr></table></td></tr>`;
}

function invoiceEmail(event, restaurant = false) {
  const name = event.guest_name || event.guestName || "Guest";
  const currency = event.currency || "INR";
  const billNumber = event.billNumber || event.bookingCode || event.orderCode || "-";
  const issued = displayDate(event.invoiceDate || event.paidAt || new Date());
  const subtotal = Number(event.subtotal);
  const taxes = Number(event.taxesAndFees);
  const total = Number(event.totalAmount ?? event.amount);
  const finalTotal = Number.isFinite(total) ? total : (Number.isFinite(subtotal) ? subtotal + (Number.isFinite(taxes) ? taxes : 0) : 0);
  const items = Array.isArray(event.items) ? event.items : [];
  const itemRows = restaurant
    ? items.map((item) => `<tr><td style="padding:12px 10px;border-bottom:1px solid ${palette.line};font-size:12px;color:${palette.ink}"><strong>${escapeHtml(item.name || "Menu item")}</strong></td><td align="center" style="padding:12px 10px;border-bottom:1px solid ${palette.line};font-size:12px;color:${palette.muted}">${escapeHtml(item.quantity || 1)}</td><td align="right" style="padding:12px 10px;border-bottom:1px solid ${palette.line};font-size:12px;color:${palette.ink}">${money(item.lineTotal ?? item.amount, currency)}</td></tr>`).join("")
    : `<tr><td style="padding:13px 10px;border-bottom:1px solid ${palette.line};font-size:12px"><strong>${escapeHtml(event.invoiceKind === "RESERVATION_UPDATE" ? "Additional reservation payment" : `${event.roomTypeName || "Room"} accommodation`)}</strong><div style="margin-top:4px;color:${palette.muted};font-size:11px">Standard hospitality room tariff</div></td><td align="center" style="padding:13px 10px;border-bottom:1px solid ${palette.line};font-size:11px;color:${palette.muted}">${money(event.roomPricePerNight, currency)}</td><td align="center" style="padding:13px 10px;border-bottom:1px solid ${palette.line};font-size:11px;color:${palette.muted}">${Number(event.totalNights) || 1} x ${Number(event.roomCount) || 1}</td><td align="right" style="padding:13px 10px;border-bottom:1px solid ${palette.line};font-size:12px">${money(Number.isFinite(subtotal) ? subtotal : finalTotal - (Number.isFinite(taxes) ? taxes : 0), currency)}</td></tr>`;
  const taxRows = !restaurant && Number.isFinite(taxes) && taxes > 0
    ? `<tr><td colspan="3" style="padding:8px 10px;color:${palette.muted};font-size:11px">Central GST (CGST)</td><td align="right" style="padding:8px 10px;color:${palette.muted};font-size:11px">${money(taxes / 2, currency)}</td></tr><tr><td colspan="3" style="padding:8px 10px;color:${palette.muted};font-size:11px">State GST (SGST)</td><td align="right" style="padding:8px 10px;color:${palette.muted};font-size:11px">${money(taxes / 2, currency)}</td></tr>`
    : "";
  const primaryRows = restaurant
    ? [["Restaurant", event.restaurant_name], ["Order reference", event.orderCode], ["Date", issued]]
    : [["Hotel", event.hotel_name], ["Room", event.roomTypeName], ["Check-in", displayDate(event.checkInDate)], ["Check-out", displayDate(event.checkOutDate)], ["Stay", `${Number(event.totalNights) || 1} night(s) - ${Number(event.roomCount) || 1} room(s)`]];
  const guestRows = [["Guest", name], ["Email", event.guest_email], ["Phone", event.guestPhone]];
  const paymentRows = [["Invoice number", billNumber], ["Transaction ID", event.transactionId], ["Payment method", event.paymentMethod], ["Date issued", issued], ["Status", event.paymentMode === "DEMO" ? "DEMO RECEIPT" : "PAID"]];
  const columns = restaurant ? 3 : 4;
  const headings = restaurant
    ? `<th align="left" style="padding:10px;font-size:10px;color:${palette.muted}">ITEM</th><th align="center" style="padding:10px;font-size:10px;color:${palette.muted}">QTY</th><th align="right" style="padding:10px;font-size:10px;color:${palette.muted}">AMOUNT (${escapeHtml(currency)})</th>`
    : `<th align="left" style="padding:10px;font-size:10px;color:${palette.muted}">DESCRIPTION</th><th align="center" style="padding:10px;font-size:10px;color:${palette.muted}">RATE / NIGHT</th><th align="center" style="padding:10px;font-size:10px;color:${palette.muted}">NIGHTS &times; ROOMS</th><th align="right" style="padding:10px;font-size:10px;color:${palette.muted}">AMOUNT (${escapeHtml(currency)})</th>`;
  const totalLabelSpan = columns - 1;
  const content = `${detailSection("Billed to", guestRows, restaurant ? "Order details" : "Reservation details", primaryRows)}${detailSection("Payment", paymentRows.slice(0, 3), "Invoice", paymentRows.slice(3))}<tr><td style="padding:20px 34px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid ${palette.line};border-radius:8px;overflow:hidden"><tr><td colspan="${columns}" style="padding:14px 12px;background:${palette.mint};color:${palette.forest};font-size:10px;font-weight:700;letter-spacing:1px">${restaurant ? "ORDER RECEIPT" : "ITEMISED TAX INVOICE"}</td></tr><tr style="background:${palette.cream}">${headings}</tr>${itemRows}${taxRows}<tr><td colspan="${totalLabelSpan}" style="padding:13px 10px;border-top:2px solid ${palette.deep};font-size:12px;font-weight:700;color:${palette.deep}">TOTAL AMOUNT PAID</td><td align="right" style="padding:13px 10px;border-top:2px solid ${palette.deep};font-size:17px;font-weight:800;color:${palette.forest}">${money(finalTotal, currency)}</td></tr></table></td></tr>${!restaurant ? `<tr><td style="padding:15px 34px 0;color:${palette.muted};font-size:10px;line-height:1.6">Candolim Beach Road, North Goa, Goa 403515<br>GSTIN: 30AABCS1429B1Z8 &middot; Contact: billing@stayease.com</td></tr>` : ""}<tr><td style="padding:12px 34px 0;color:${palette.muted};font-size:10px;line-height:1.6">${event.paymentMode === "DEMO" ? "Demo payment only. No money was transferred. This is not a tax invoice." : "Payment received in full. This email contains your itemised bill for your records; no PDF is attached."}</td></tr>`;
  const text = `${restaurant ? "Restaurant receipt" : "StayEase tax invoice"}\n${billNumber}\n\nGuest: ${name}\n${primaryRows.map(([label, value]) => `${label}: ${value || "-"}`).join("\n")}\nTransaction ID: ${event.transactionId || "-"}\nPayment method: ${event.paymentMethod || "-"}\nSubtotal: ${money(Number.isFinite(subtotal) ? subtotal : finalTotal - (Number.isFinite(taxes) ? taxes : 0), currency)}\nTaxes and fees: ${money(Number.isFinite(taxes) ? taxes : 0, currency)}\nTotal paid: ${money(finalTotal, currency)}\n\nThis email contains your itemised bill; no PDF is attached.`;
  return {
    subject: `${restaurant ? "Restaurant receipt" : "StayEase tax invoice"} - ${billNumber}`,
    text,
    html: emailShell({ preheader: `${restaurant ? "Restaurant receipt" : "Tax invoice"} ${billNumber} - ${money(finalTotal, currency)} paid`, eyebrow: event.paymentMode === "DEMO" ? "Demo receipt" : "Payment receipt", title: restaurant ? "Your restaurant bill" : "Your StayEase invoice", intro: `Hello ${name}, your payment has been received. Here is the itemised ${restaurant ? "order receipt" : "invoice"} for your records.`, content, actionUrl: event.receiptUrl, actionLabel: "Open full bill", qrImageCid: event.qrToken ? "stayease-qr" : undefined }),
  };
}

function emailFor(event) {
  const to = String(event.guest_email || event.guestEmail || "").trim();
  if (!to || !to.includes("@")) return null;
  const name = event.guest_name || event.guestName || "Guest";
  let subject = "StayEase update";
  let message = "We have an update for you.";
  let actionUrl = "";
  let eyebrow = "A note from StayEase";
  let title = "Your StayEase update";
  let leftTitle = "Reservation";
  let leftRows = [];
  let rightTitle = "Stay details";
  let rightRows = [];
  switch (event.event_type) {
    case "booking.held":
    case "booking.confirmed":
      subject = `Reservation ${event.booking_code || "update"}`;
      eyebrow = event.event_type === "booking.confirmed" ? "Reservation confirmed" : "Reservation received";
      title = event.event_type === "booking.confirmed" ? "Your stay is confirmed" : "We've received your reservation";
      message = event.message || "Your hotel reservation has been updated.";
      leftTitle = "Booking reference";
      leftRows = [["Reference", event.booking_code], ["Hotel", event.hotel_name], ["Room", event.room_type]];
      rightTitle = "Your stay";
      rightRows = [["Check-in", displayDate(event.check_in)], ["Check-out", displayDate(event.check_out)], ["Guests", event.guests_count], ["Rooms", event.room_count], ["Estimated total", money(event.total_price)]];
      if (event.booking_code) actionUrl = `${frontendUrl}/booking/confirmation?code=${encodeURIComponent(event.booking_code)}`;
      break;
    case "booking.cancelled":
    case "booking.updated":
      subject = `Reservation ${event.booking_code || "update"}`;
      eyebrow = event.event_type === "booking.cancelled" ? "Reservation cancelled" : "Reservation updated";
      title = event.event_type === "booking.cancelled" ? "Your reservation has been cancelled" : "Your stay details have changed";
      message = event.message || "Your hotel reservation has been updated.";
      leftTitle = "Booking reference";
      leftRows = [["Reference", event.booking_code], ["Hotel", event.hotel_name]];
      rightTitle = "Stay dates";
      rightRows = [["Check-in", displayDate(event.check_in)], ["Check-out", displayDate(event.check_out)], ["Status", event.status]];
      if (event.booking_code) actionUrl = `${frontendUrl}/booking/confirmation?code=${encodeURIComponent(event.booking_code)}`;
      break;
    case "restaurant.reservation.created":
      subject = `Table reservation ${event.reservationCode || "confirmed"}`;
      eyebrow = "Dining reservation confirmed";
      title = "Your table is reserved";
      message = "We look forward to welcoming you.";
      leftTitle = "Reservation reference";
      leftRows = [["Reference", event.reservationCode], ["Restaurant", event.restaurant_name]];
      rightTitle = "Visit details";
      rightRows = [["Date and time", displayDate(event.starts_at)], ["Party size", event.party_size], ["Duration", event.duration_minutes ? `${event.duration_minutes} minutes` : undefined]];
      if (event.reservationId) actionUrl = `${frontendUrl}/restaurants/reservations/${encodeURIComponent(event.reservationId)}`;
      break;
    case "restaurant.order.created":
      subject = `Order ${event.orderCode} received`;
      eyebrow = "Order received";
      title = "Your order is being prepared";
      message = `Your order at ${event.restaurant_name || "the restaurant"} is being prepared.`;
      leftTitle = "Order reference";
      leftRows = [["Order", event.orderCode], ["Restaurant", event.restaurant_name]];
      rightTitle = "Order summary";
      rightRows = [["Items", (event.items || []).map((item) => `${item.quantity} x ${item.name}`).join(", ")], ["Order total", money(event.total, event.currency)]];
      break;
    case "restaurant.bill.paid":
      return { to, ...invoiceEmail(event, true) };
    case "payment.succeeded":
      return { to, ...invoiceEmail(event, false) };
    default:
      return null;
  }
  const content = `${detailSection(leftTitle, leftRows, rightTitle, rightRows)}<tr><td style="padding:18px 34px 8px;color:${palette.muted};font-size:11px;line-height:1.6">Please keep this email for your records. You can open your StayEase account to review the latest details.</td></tr>`;
  const text = `Hello ${name},\n\n${message}\n\n${leftRows.concat(rightRows).filter(([, value]) => value !== undefined && value !== null && value !== "").map(([label, value]) => `${label}: ${value}`).join("\n")}${actionUrl ? `\n\nView details: ${actionUrl}` : ""}\n\nStayEase`;
  return { to, subject, text, html: emailShell({ preheader: message, eyebrow, title, intro: `Hello ${name}, ${message}`, content, actionUrl, actionLabel: "View reservation", qrImageCid: event.qrToken ? "stayease-qr" : undefined }) };
}
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-notification-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/mailer/events")) {
    return Response.json({ error: "Not found" }, { status: 404, headers: corsHeaders });
  }

  const expectedSecret = Deno.env.get("MAILER_FUNCTION_TOKEN");
  if (!expectedSecret || request.headers.get("x-notification-secret") !== expectedSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  try {
    const event = await request.json();
    if (!event || typeof event !== "object" || Array.isArray(event)) {
      return Response.json({ error: "Invalid event" }, { status: 400, headers: corsHeaders });
    }
    const mail = emailFor(event);
    if (!mail) return Response.json({ accepted: true, sent: false }, { status: 202, headers: corsHeaders });
    if (!transporter) {
      console.error("Mailer SMTP is not configured; refusing to acknowledge notification delivery");
      return Response.json({ accepted: false, error: "Email delivery is not configured" }, { status: 503, headers: corsHeaders });
    }
    const qrDataUrl = typeof event.qrToken === "string" && event.qrToken ? await QRCode.toDataURL(event.qrToken, { width: 420, margin: 2, errorCorrectionLevel: "M" }) : "";
    const qrContent = qrDataUrl ? Uint8Array.from(atob(qrDataUrl.split(",")[1]), (character) => character.charCodeAt(0)) : undefined;
    const attachments = qrContent ? [{ filename: "stayease-check-in-qr.png", content: qrContent, contentType: "image/png", cid: "stayease-qr" }] : [];
    const result = await transporter.sendMail({
      from: Deno.env.get("MAIL_FROM"),
      ...mail,
      text: { content: mail.text, contentType: "text/plain; charset=utf-8" },
      html: { content: mail.html, contentType: "text/html; charset=utf-8" },
      attachments,
    });
    console.log(`Email sent: ${result.messageId}`);
    return Response.json({ accepted: true, sent: true }, { headers: corsHeaders });
  } catch (error) {
    console.error("Email event failed:", error);
    return Response.json({ accepted: false, error: "Email delivery failed" }, { status: 502, headers: corsHeaders });
  }
});


