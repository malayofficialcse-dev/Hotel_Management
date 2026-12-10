import "dotenv/config";
import { PrismaClient } from "../dist/generated/prisma/index.js";

const prisma = new PrismaClient();

// Central Government gazetted holidays and restricted holidays for India.
// Restricted holidays are stored as OPTIONAL so each property can decide its policy.
const holidayRows = [
  // 2026 gazetted holidays
  ["Republic Day", "2026-01-26", "PUBLIC"],
  ["Holi", "2026-03-04", "PUBLIC"],
  ["Id-ul-Fitr", "2026-03-21", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Ram Navami", "2026-03-26", "PUBLIC"],
  ["Mahavir Jayanti", "2026-03-31", "PUBLIC"],
  ["Good Friday", "2026-04-03", "PUBLIC"],
  ["Buddha Purnima", "2026-05-01", "PUBLIC"],
  ["Id-ul-Zuha (Bakrid)", "2026-05-27", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Muharram", "2026-06-26", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Independence Day", "2026-08-15", "PUBLIC"],
  ["Milad-un-Nabi / Id-e-Milad", "2026-08-26", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Janmashtami (Vaishnav)", "2026-09-04", "PUBLIC"],
  ["Mahatma Gandhi Jayanti", "2026-10-02", "PUBLIC"],
  ["Dussehra (Vijay Dashami)", "2026-10-20", "PUBLIC"],
  ["Diwali (Deepavali)", "2026-11-08", "PUBLIC"],
  ["Guru Nanak's Birthday", "2026-11-24", "PUBLIC"],
  ["Christmas Day", "2026-12-25", "PUBLIC"],

  // 2026 restricted holidays
  ["New Year's Day", "2026-01-01", "OPTIONAL"],
  ["Hazarat Ali's Birthday", "2026-01-03", "OPTIONAL", "Islamic-calendar date; confirm locally."],
  ["Makar Sankranti", "2026-01-14", "OPTIONAL"],
  ["Magha Bihu / Pongal", "2026-01-14", "OPTIONAL"],
  ["Sri Panchami / Basant Panchami", "2026-01-23", "OPTIONAL"],
  ["Guru Ravi Das's Birthday", "2026-02-01", "OPTIONAL"],
  ["Swami Dayananda Saraswati's Birthday", "2026-02-12", "OPTIONAL"],
  ["Maha Shivratri", "2026-02-15", "OPTIONAL"],
  ["Shivaji Jayanti", "2026-02-19", "OPTIONAL"],
  ["Holika Dahan", "2026-03-03", "OPTIONAL"],
  ["Dolyatra", "2026-03-03", "OPTIONAL"],
  ["Chaitra Sukladi / Gudi Padava / Ugadi / Cheti Chand", "2026-03-19", "OPTIONAL"],
  ["Jamat-ul-Vida", "2026-03-20", "OPTIONAL", "Islamic-calendar date; confirm locally."],
  ["Easter Sunday", "2026-04-05", "OPTIONAL"],
  ["Vaisakhi / Visu / Meshadi (Tamil New Year's Day)", "2026-04-14", "OPTIONAL"],
  ["Vaisakhadi (Bengal) / Bahag Bihu (Assam)", "2026-04-15", "OPTIONAL"],
  ["Guru Rabindranath Tagore's Birthday", "2026-05-09", "OPTIONAL"],
  ["Rath Yatra", "2026-07-16", "OPTIONAL"],
  ["Parsi New Year's Day / Nauraj", "2026-08-15", "OPTIONAL"],
  ["Onam / Thiru Onam", "2026-08-26", "OPTIONAL"],
  ["Raksha Bandhan", "2026-08-28", "OPTIONAL"],
  ["Ganesh Chaturthi / Vinayak Chaturthi", "2026-09-14", "OPTIONAL"],
  ["Dussehra (Saptami)", "2026-10-18", "OPTIONAL"],
  ["Dussehra (Mahashtami)", "2026-10-19", "OPTIONAL"],
  ["Dussehra (Mahanavmi)", "2026-10-20", "OPTIONAL"],
  ["Maharishi Valmiki's Birthday", "2026-10-26", "OPTIONAL"],
  ["Karaka Chaturthi (Karwa Chauth)", "2026-10-29", "OPTIONAL"],
  ["Naraka Chaturdasi", "2026-11-08", "OPTIONAL"],
  ["Govardhan Puja", "2026-11-09", "OPTIONAL"],
  ["Bhai Duj", "2026-11-11", "OPTIONAL"],
  ["Chhath Puja", "2026-11-15", "OPTIONAL"],
  ["Guru Teg Bahadur's Martyrdom Day", "2026-11-24", "OPTIONAL"],
  ["Hazarat Ali's Birthday", "2026-12-23", "OPTIONAL", "Islamic-calendar date; confirm locally."],
  ["Christmas Eve", "2026-12-24", "OPTIONAL"],

  // 2027 gazetted holidays
  ["Republic Day", "2027-01-26", "PUBLIC"],
  ["Id-ul-Fitr", "2027-03-10", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Holi", "2027-03-23", "PUBLIC"],
  ["Good Friday", "2027-03-26", "PUBLIC"],
  ["Ram Navami", "2027-04-15", "PUBLIC"],
  ["Mahavir Jayanti", "2027-04-19", "PUBLIC"],
  ["Id-ul-Zuha (Bakrid)", "2027-05-17", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Buddha Purnima", "2027-05-20", "PUBLIC"],
  ["Muharram", "2027-06-16", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Independence Day", "2027-08-15", "PUBLIC"],
  ["Milad-un-Nabi / Id-e-Milad", "2027-08-15", "PUBLIC", "Moon-sighting date; confirm local notification."],
  ["Janmashtami (Vaishnav)", "2027-08-25", "PUBLIC"],
  ["Mahatma Gandhi Jayanti", "2027-10-02", "PUBLIC"],
  ["Dussehra (Vijay Dashami)", "2027-10-09", "PUBLIC"],
  ["Diwali (Deepavali)", "2027-10-29", "PUBLIC"],
  ["Guru Nanak's Birthday", "2027-11-14", "PUBLIC"],
  ["Christmas Day", "2027-12-25", "PUBLIC"],

  // 2027 restricted holidays
  ["New Year's Day", "2027-01-01", "OPTIONAL"],
  ["Makar Sankranti / Magha Bihu", "2027-01-14", "OPTIONAL"],
  ["Pongal / Guru Gobind Singh's Birthday", "2027-01-15", "OPTIONAL"],
  ["Sri Panchami / Basant Panchami", "2027-02-11", "OPTIONAL"],
  ["Shivaji Jayanti", "2027-02-19", "OPTIONAL"],
  ["Guru Ravi Das's Birthday", "2027-02-20", "OPTIONAL"],
  ["Swami Dayananda Saraswati's Birthday", "2027-03-02", "OPTIONAL"],
  ["Jamat-ul-Vida", "2027-03-05", "OPTIONAL", "Islamic-calendar date; confirm locally."],
  ["Maha Shivratri", "2027-03-06", "OPTIONAL"],
  ["Holika Dahan / Dolyatra", "2027-03-22", "OPTIONAL"],
  ["Easter Sunday", "2027-03-28", "OPTIONAL"],
  ["Chaitra Sukladi / Gudi Padava / Ugadi / Cheti Chand / 1st Navratra", "2027-04-07", "OPTIONAL"],
  ["Vaisakhi / Vishu / Meshadi (Tamil New Year's Day)", "2027-04-14", "OPTIONAL"],
  ["Vaisakhadi (Bengal) / Bahag Bihu (Assam)", "2027-04-15", "OPTIONAL"],
  ["Guru Rabindranath Tagore's Birthday", "2027-05-09", "OPTIONAL"],
  ["Rath Yatra", "2027-07-05", "OPTIONAL"],
  ["Parsi New Year's Day / Navroz", "2027-08-15", "OPTIONAL"],
  ["Raksha Bandhan", "2027-08-17", "OPTIONAL"],
  ["Ganesh Chaturthi / Vinayak Chaturthi", "2027-09-04", "OPTIONAL"],
  ["Onam / Thiru Onam", "2027-09-12", "OPTIONAL"],
  ["Dussehra (Saptami)", "2027-10-06", "OPTIONAL"],
  ["Dussehra (Mahashtami)", "2027-10-07", "OPTIONAL"],
  ["Dussehra (Mahanavmi)", "2027-10-08", "OPTIONAL"],
  ["Maharishi Valmiki's Birthday", "2027-10-15", "OPTIONAL"],
  ["Karaka Chaturthi (Karwa Chauth)", "2027-10-18", "OPTIONAL"],
  ["Naraka Chaturdasi", "2027-10-28", "OPTIONAL"],
  ["Govardhan Puja", "2027-10-30", "OPTIONAL"],
  ["Bhai Duj", "2027-10-31", "OPTIONAL"],
  ["Chhath Puja", "2027-11-04", "OPTIONAL"],
  ["Guru Teg Bahadur's Martyrdom Day", "2027-11-24", "OPTIONAL"],
  ["Hazarat Ali's Birthday", "2027-12-12", "OPTIONAL", "Islamic-calendar date; confirm locally."],
  ["Christmas Eve", "2027-12-24", "OPTIONAL"],
];

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

try {
  const existing = await prisma.holiday.findMany({
    where: { hotelId: null, date: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2028-01-01T00:00:00Z") } },
    select: { name: true, date: true },
  });
  const existingKeys = new Set(existing.map((row) => `${dateKey(row.date)}|${row.name.toLowerCase()}`));
  const missing = holidayRows.filter(([name, date]) => !existingKeys.has(`${date}|${name.toLowerCase()}`));

  if (missing.length) {
    await prisma.holiday.createMany({
      data: missing.map(([name, date, type, note]) => ({
        name,
        date: new Date(`${date}T00:00:00.000Z`),
        type,
        hotelId: null,
        description: [
          `${type === "PUBLIC" ? "Central Government gazetted holiday" : "Central Government restricted holiday"} for India (${date.slice(0, 4)}).`,
          note,
        ].filter(Boolean).join(" "),
      })),
    });
  }

  console.log(`Holiday seed complete: added ${missing.length}, already present ${holidayRows.length - missing.length}; total source records ${holidayRows.length}.`);
} finally {
  await prisma.$disconnect();
}
