import { langsmith } from "../../observability/langsmith.tracer.js";
import { DESTINATION_GUIDES } from "../../knowledge/destination-guides.js";
import { localVectorStore } from "../../vector/local-vector-store.js";
import type { ConciergeState } from "../state.js";

export async function routerNode(state: ConciergeState): Promise<Partial<ConciergeState>> {
  const spanId = langsmith.startSpan(state.traceId, "supervisor_router_node", "router", { query: state.query });
  const q = state.query.toLowerCase();
  let intent: ConciergeState["intent"] = "GENERAL";

  const serviceTopic = /towel|pillow|blanket|water|clean|bed|shampoo|soap|housekeep|check-out|checkout|maintenance|\bac\b|plumbing|room\s*\d+/i.test(q);
  const serviceQuestion = /^(how|what|where|when|can i|do i|should i)\b/i.test(q);
  const serviceAction = /\b(send|bring|request|need|please|deliver|dispatch|fix|clean|provide|could you|can you|i want|i need)\b/i.test(q);
  const isService = serviceTopic && !serviceQuestion && serviceAction;
  const isHotelSearch = /hotel|villa|resort|stay|book|under\s*(?:₹|rs\.?|inr)?\s*\d+|beachfront|pool|view|property|cottage|retreat|where can i stay/i.test(q);
  const isItinerary = /itinerary|explore|sightsee|visit|food|eat|ferry|places to|what to do|things to do|must visit|attraction|monument/i.test(q);

  if (isService) intent = "IN_STAY_SERVICE";
  else if (isItinerary) intent = "ITINERARY_PLANNER";
  else if (isHotelSearch) intent = "HOTEL_RECOMMENDATION";

  let city: string | undefined;
  const aliases: Array<[RegExp, string]> = [
    [/\b(goa|candolim|calangute|panaji)\b/i, "Goa"], [/\b(kolkata|calcutta)\b/i, "Kolkata"], [/\b(mumbai|bombay)\b/i, "Mumbai"],
    [/\budaipur\b/i, "Udaipur"], [/\b(kumarakom|kottayam)\b/i, "Kumarakom"],
    [/\bjaipur\b/i, "Jaipur"], [/\bjodhpur\b/i, "Jodhpur"], [/\bmunnar\b/i, "Munnar"],
  ];
  for (const [pattern, name] of aliases) if (pattern.test(q)) { city = name; break; }
  if (!city) {
    city = localVectorStore.getRecords().map((record) => String(record.metadata.city || "")).find((name) => name && q.includes(name.toLowerCase()))
      || Object.values(DESTINATION_GUIDES).map((guide) => guide.city).find((name) => q.includes(name.toLowerCase()));
  }
  if (!city && state.context?.currentCity) city = state.context.currentCity;
  if (city && intent === "GENERAL" && !isItinerary) intent = "HOTEL_RECOMMENDATION";

  const priceMatch = q.match(/(?:under|below|less than|within|budget(?: of)?)\s*(?:₹|rs\.?|inr)?\s*([0-9,]+)/i);
  const maxPrice = priceMatch ? Number(priceMatch[1].replace(/,/g, "")) : undefined;

  const amenities: string[] = [];
  if (/private pool/i.test(q)) amenities.push("private pool");
  else if (/pool|swimming/i.test(q)) amenities.push("pool");
  if (/beach|beachfront|sea/i.test(q)) amenities.push("beachfront");
  if (/quiet|peaceful|calm/i.test(q)) amenities.push("quiet");
  if (/spa|massage/i.test(q)) amenities.push("spa");
  if (/breakfast/i.test(q)) amenities.push("breakfast");
  if (/wifi|wi-fi|internet/i.test(q)) amenities.push("wifi");
  if (/lake\s*view/i.test(q)) amenities.push("lake view");
  if (/sea\s*view|ocean\s*view/i.test(q)) amenities.push("sea view");
  if (/mountain\s*view/i.test(q)) amenities.push("mountain view");
  if (/family|kid.?friendly/i.test(q)) amenities.push("family friendly");
  if (/romantic|honeymoon/i.test(q)) amenities.push("romantic");

  const roomMatch = q.match(/(?:room|rm|suite)\s*(?:no\.?|#)?\s*([0-9]{2,4})/i);
  const roomNumber = roomMatch?.[1] || state.context?.roomNumber;
  const timeMatch = q.match(/at\s*([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)/i);
  let category: string | undefined;
  if (/villa/i.test(q)) category = "Villas & retreats";
  else if (/beach/i.test(q)) category = "Beach resorts";
  else if (/heritage|palace/i.test(q)) category = "Heritage stays";

  langsmith.endSpan(state.traceId, spanId, { intent, city, maxPrice, roomNumber, amenities });
  return {
    intent,
    extractedEntities: { city, maxPrice, category, amenities, roomNumber, time: timeMatch?.[1], serviceType: isService ? q : undefined },
  };
}
