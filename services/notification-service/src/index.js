require("dotenv").config();
const http = require("node:http");
const nodemailer = require("nodemailer");

const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const smtpConfigured = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS && process.env.MAIL_FROM);
const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: process.env.SMTP_SECURE !== "false",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function emailFor(event) {
  const to = String(event.guest_email || event.guestEmail || "").trim();
  if (!to || !to.includes("@")) return null;
  const name = event.guest_name || event.guestName || "Guest";
  const details = [];
  let subject = "StayEase update";
  let heading = "Thank you for choosing StayEase";
  let message = "We have an update for you.";
  let actionUrl = "";
  switch (event.event_type) {
    case "booking.held":
    case "booking.confirmed":
      subject = `Reservation ${event.booking_code || "update"}`;
      heading = event.event_type === "booking.confirmed" ? "Your reservation is confirmed" : "We received your reservation";
      message = event.message || "Your hotel reservation has been updated.";
      details.push(["Reservation", event.booking_code], ["Hotel", event.hotel_name], ["Room", event.room_type], ["Check-in", event.check_in], ["Check-out", event.check_out], ["Total", event.total_price]);
      if (event.booking_code) actionUrl = `${frontendUrl}/booking/confirmation?code=${encodeURIComponent(event.booking_code)}`;
      break;
    case "booking.cancelled":
    case "booking.updated":
      subject = `Reservation ${event.booking_code || "update"}`;
      heading = event.event_type === "booking.cancelled" ? "Your reservation was cancelled" : "Your reservation was updated";
      message = event.message || "Your hotel reservation has been updated.";
      details.push(["Reservation", event.booking_code], ["Hotel", event.hotel_name], ["Check-in", event.check_in], ["Check-out", event.check_out]);
      break;
    case "restaurant.reservation.created":
      subject = `Table reservation ${event.reservationCode || "confirmed"}`;
      heading = "Your table is reserved";
      message = "We look forward to welcoming you.";
      details.push(["Reservation", event.reservationCode], ["Restaurant", event.restaurant_name], ["Date and time", event.starts_at], ["Party size", event.party_size]);
      break;
    case "restaurant.order.created":
      subject = `Order ${event.orderCode} received`;
      heading = "Your order has been received";
      message = `Your order at ${event.restaurant_name || "the restaurant"} is being prepared.`;
      details.push(["Order", event.orderCode], ["Restaurant", event.restaurant_name], ["Items", (event.items || []).map((item) => `${item.quantity} x ${item.name}`).join(", ")], ["Total", `${event.currency || "INR"} ${event.total ?? ""}`]);
      break;
    case "restaurant.bill.paid":
      subject = `Receipt for order ${event.orderCode || ""}`;
      heading = "Payment received";
      message = "Your restaurant bill has been paid. Thank you.";
      details.push(["Order", event.orderCode], ["Bill", event.billNumber], ["Restaurant", event.restaurant_name], ["Paid", `${event.currency || "INR"} ${event.amount ?? ""}`]);
      actionUrl = event.receiptUrl || "";
      break;
    case "payment.succeeded":
      subject = `Payment receipt for ${event.bookingCode || "your reservation"}`;
      heading = "Your payment is confirmed";
      message = "Your hotel payment was successful. Your bill is ready.";
      details.push(["Reservation", event.bookingCode], ["Bill", event.billNumber], ["Hotel", event.hotel_name], ["Paid", `${event.currency || "INR"} ${event.totalAmount ?? event.amount ?? ""}`]);
      actionUrl = event.receiptUrl || "";
      break;
    default:
      return null;
  }
  const rows = details.filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([label, value]) => `<tr><td style="padding:6px 12px 6px 0;color:#555">${escapeHtml(label)}</td><td style="padding:6px 0"><strong>${escapeHtml(value)}</strong></td></tr>`).join("");
  const link = actionUrl ? `<p><a href="${escapeHtml(actionUrl)}">View your reservation or receipt</a></p>` : "";
  const textDetails = details.filter(([, value]) => value !== undefined && value !== null && value !== "").map(([label, value]) => `${label}: ${value}`).join("\n");
  return { to, subject, text: `Hello ${name},\n\n${message}\n\n${textDetails}${actionUrl ? `\n\nView details: ${actionUrl}` : ""}\n\nStayEase`, html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#222"><h2>${escapeHtml(heading)}</h2><p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(message)}</p><table>${rows}</table>${link}<p>StayEase</p></div>` };
}

const server = http.createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok", smtpConfigured: Boolean(transporter) }));
    return;
  }
  if (request.method !== "POST" || request.url !== "/events") {
    response.writeHead(404).end();
    return;
  }
  let raw = "";
  request.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > 1_000_000) request.destroy();
  });
  request.on("end", async () => {
    try {
      const event = JSON.parse(raw || "{}");
      const mail = emailFor(event);
      if (!mail) {
        response.writeHead(202).end(JSON.stringify({ accepted: true, sent: false }));
        return;
      }
      if (!transporter) {
        console.log(`[email preview] ${mail.to} | ${mail.subject}`);
        response.writeHead(202, { "content-type": "application/json" });
        response.end(JSON.stringify({ accepted: true, sent: false, reason: "SMTP is not configured" }));
        return;
      }
      const result = await transporter.sendMail({ from: process.env.MAIL_FROM, ...mail });
      console.log(`Email sent: ${result.messageId}`);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ accepted: true, sent: true }));
    } catch (error) {
      console.error("Email event failed:", error);
      if (!response.headersSent) response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ accepted: false, error: "Email delivery failed" }));
    }
  });
});

const port = Number(process.env.PORT || 8010);
server.listen(port, "127.0.0.1", () => {
  console.log(`Email service listening at http://127.0.0.1:${port}`);
  console.log(transporter ? `SMTP ready; sender: ${process.env.MAIL_FROM}` : "Log-only mode: configure SMTP_USER, SMTP_PASS, and MAIL_FROM to send mail.");
});
