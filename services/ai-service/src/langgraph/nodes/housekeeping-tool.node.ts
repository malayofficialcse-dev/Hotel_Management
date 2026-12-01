import { env } from "../../config/env.js";
import { langsmith } from "../../observability/langsmith.tracer.js";
import type { ConciergeState, ServiceTicket } from "../state.js";

export async function housekeepingToolNode(state: ConciergeState): Promise<Partial<ConciergeState>> {
  const spanId = langsmith.startSpan(state.traceId, "housekeeping_service_tool", "tool", {
    query: state.query,
    roomNumber: state.extractedEntities.roomNumber,
    serviceType: state.extractedEntities.serviceType,
  });

  const room = state.extractedEntities.roomNumber || state.context?.roomNumber;
  const bookingCode = state.context?.bookingCode?.trim();
  const service = state.extractedEntities.serviceType || "Guest in-stay assistance";
  const priority = /urgent|emergency|flood|leak|broken/i.test(state.query)
    ? "URGENT"
    : /check-out|checkout/i.test(state.query)
      ? "HIGH"
      : "NORMAL";

  if (!state.authorization || !/^Bearer\s+\S+$/i.test(state.authorization)) {
      const serviceError = "Please sign in to your StayEase account before submitting an in-stay room service request.";
      langsmith.endSpan(state.traceId, spanId, { serviceError });
      return { serviceError };
    }

    if (!bookingCode || !room) {
      const serviceError = !bookingCode
        ? "I need an active confirmed booking before I can dispatch a room service request."
        : "Please include your room number so I can send this request to the right room.";
      langsmith.endSpan(state.traceId, spanId, { serviceError });
      return { serviceError };
    }

    try {
        // Verify booking ownership and active stay server-side via booking-service
        const bookingServiceUrl = (process.env.BOOKING_SERVICE_URL || "http://localhost:8005").replace(/\/$/, "");
        const bookingResp = await fetch(`${bookingServiceUrl}/api/v1/bookings/code/${encodeURIComponent(bookingCode)}`, {
          headers: { Authorization: state.authorization },
          signal: AbortSignal.timeout(3000),
        });
    if(!bookingResp.ok) {
          throw new Error("Could not verify your active reservation for room service.");
    }
    const bookingJson = await bookingResp.json() as { data?: any };
    const booking = bookingJson?.data;
    if (!booking?.id || !booking?.hotel_id || /cancelled|expired|checked_out/i.test(String(booking.status || ""))) {
      throw new Error("Only active reservations can submit room service requests.");
    }

    const requestResp = await fetch(
      `${bookingServiceUrl}/api/v1/bookings/${encodeURIComponent(booking.id)}/service-requests`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: state.authorization,
        },
        body: JSON.stringify({
          requestType: /towel/i.test(state.query)
            ? "EXTRA_TOWELS"
            : /check-out|checkout/i.test(state.query)
              ? "LATE_CHECKOUT"
              : /leak|broken|ac|plumbing|maintenance/i.test(state.query)
                ? "MAINTENANCE"
                : /clean|housekeep|bed/i.test(state.query)
                  ? "HOUSEKEEPING"
                  : "OTHER",
          details: `Room ${room}: ${state.query.slice(0, 450)}`,
        }),
        signal: AbortSignal.timeout(3000),
      }
    );

    if (!requestResp.ok) throw new Error(`Service request failed with HTTP ${requestResp.status}`);
    const createdJson = await requestResp.json() as { data?: { id?: string; createdAt?: string } };
    const created = createdJson?.data;
    const serviceTicket: ServiceTicket = {
      ticketId: String(created?.id || ""),
      hotelId: String(booking.hotel_id),
      roomNumber: room,
      serviceType: service,
      priority,
      notes: state.query,
      status: "DISPATCHED",
      scheduledTime: state.extractedEntities.time || "As soon as staff is available",
      createdAt: created?.createdAt || new Date().toISOString(),
    };
    langsmith.endSpan(state.traceId, spanId, { serviceTicket });
    return { serviceTicket };
  } catch (error) {
    const serviceError = error instanceof Error ? error.message : "Service request could not be processed.";
    langsmith.endSpan(state.traceId, spanId, {}, serviceError);
    return { serviceError };
  }
}
