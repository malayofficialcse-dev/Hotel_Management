"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, type AdminBooking, type AdminDepartment, type AdminEmployee, type AdminHotel, type AdminOffer, type AdminPayment, type AdminReview, type AdminRoom, type AdminRoomOccupancyDay, type HousekeepingTask, type RestaurantOrder, type RestaurantOrderPaymentRecord } from "@/lib/api-client";
import { exportToExcel } from "@/lib/export-excel";
import { DownloadIcon } from "@/components/icons";
import { AdminPagination } from "./admin-pagination";
import { PaymentsWorkspace } from "./payments-workspace";
import { ReservationsWorkspace } from "./reservations-workspace";
import { HousekeepingWorkspace } from "./housekeeping-workspace";
import { EmployeesWorkspace } from "./employees-workspace";
import { HrWorkspace } from "./hr-workspace";
import { EmployeeSelfServiceWorkspace } from "./employee-self-service-workspace";
import { ProfileWorkspace } from "./profile-workspace";
import { RolesWorkspace } from "./roles-workspace";
import { GuestRequestsWorkspace } from "./guest-requests-workspace";
import { RestaurantsWorkspace } from "./restaurants-workspace";
import { RestaurantDiningWorkspace } from "./restaurant-dining-workspace";
import { RestaurantFrontDeskWorkspace } from "./restaurant-front-desk-workspace";
import { RestaurantOrdersWorkspace } from "./restaurant-orders-workspace";
import { RestaurantOrderPaymentsWorkspace } from "./restaurant-order-payments-workspace";
import { ADMIN_MODULES, canPerform, getEffectivePermissions, type AdminModule } from "@/lib/rbac";
import {
  sectionTabs,
  sectionTitles,
  type AdminRecord,
  type AdminSection,
} from "./admin-data";

const formatNumber = (value: number) => value.toLocaleString("en-IN");

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function roomMonthRange(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return {
    startDate: `${month}-01`,
    endDate: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function roomCalendarDates(month: string): Array<string | null> {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const dates: Array<string | null> = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    dates.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  return dates;
}

function shiftRoomMonth(month: string, selectedDate: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const shiftedMonth = new Date(year, monthNumber - 1 + offset, 1);
  const monthKey = `${shiftedMonth.getFullYear()}-${String(shiftedMonth.getMonth() + 1).padStart(2, "0")}`;
  const lastDay = new Date(shiftedMonth.getFullYear(), shiftedMonth.getMonth() + 1, 0).getDate();
  const selectedDay = Math.min(Number(selectedDate.slice(-2)), lastDay);
  return { month: monthKey, date: `${monthKey}-${String(selectedDay).padStart(2, "0")}` };
}

function formatRoomDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

async function loadLiveRecords(section: AdminSection): Promise<AdminRecord[] | null> {
  const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  if (section === "reservations") {
    const result = await api.getAdminReservations();
    return result.bookings.map((booking: AdminBooking) => ({
      id: booking.booking_code,
      name: `${booking.guest_first_name} ${booking.guest_last_name}`.trim(),
      detail: `${booking.hotel_name} · ${booking.room_type_name}`,
      status: booking.status.replaceAll("_", " "),
      value: `₹${booking.total_price.toLocaleString("en-IN")}`,
      date: new Date(booking.created_at || booking.check_in_date).toLocaleString("en-IN"),
    }));
  }
  if (section === "hotels") {
    const rows = await api.getAdminHotels();
    return rows.map((hotel: AdminHotel) => ({
      id: hotel.slug || hotel._id,
      image: hotel.mainImage || hotel.galleryImages?.[0],
      name: hotel.name,
      detail: `${hotel.location} · ${hotel.city}`,
      status: hotel.isActive ? "Active" : "Inactive",
      value: `${hotel.rating} / 5`,
      date,
    }));
  }
  if (section === "rooms") {
    const rows = await api.getAdminRooms();
    return rows.map((room: AdminRoom) => ({
      id: room._id,
      image: room.image,
      room,
      name: room.name,
      detail: `${room.hotelId} · ${room.bedType || `${room.capacity} guests`}`,
      status: room.isActive ? "Active" : "Inactive",
      value: `${room.totalInventory} rooms · ₹${room.price.toLocaleString("en-IN")} / night`,
      date,
    }));
  }
  if (section === "departments") {
    const rows = await api.getAdminDepartments();
    return rows.map((department: AdminDepartment) => ({
      id: department._id,
      name: department.name,
      detail: department.description || "Shared across all properties",
      status: department.isActive ? "Active" : "Inactive",
      value: "Department",
      date,
    }));
  }
  if (section === "employees") {
    const rows = await api.getAdminEmployees();
    return rows.map((employee: AdminEmployee) => ({
      id: employee.employeeCode || employee.id,
      name: employee.name,
      detail: `${employee.department?.name || employee.departmentId} · ${employee.email}`,
      status: employee.isActive ? "Active" : "Inactive",
      value: employee.position,
      date: employee.joiningDate
        ? new Date(employee.joiningDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : date,
    }));
  }
  if (section === "housekeeping") {
    const rows = await api.getAdminHousekeepingTasks();
    return rows.map((task: HousekeepingTask) => {
      const guestText = task.guestName && task.guestName !== "Vacant"
        ? ` · Guest: ${task.guestName}${task.bookingReference ? ` (${task.bookingReference})` : ""}`
        : task.guestName === "Vacant"
          ? " · Vacant"
          : "";
      const taskDateText = task.taskDate ? ` · Scheduled: ${task.taskDate}` : "";
      return {
        id: task._id,
        name: `Room ${task.roomNumber}`,
        detail: `${task.hotelId} · ${task.taskType || "STANDARD"}${taskDateText}${guestText}`,
        status: task.status.replaceAll("_", " "),
        value: task.assignedTo || "Unassigned",
        date: task.taskDate || (task.updatedAt ? new Date(task.updatedAt).toLocaleDateString("en-IN") : date),
      };
    });
  }
  if (section === "offers") {
    const rows = await api.getAdminOffers();
    return rows.map((offer: AdminOffer) => ({
      id: offer._id,
      name: offer.name,
      detail: `${offer.code} · ${offer.discountValue}${offer.discountType === "PERCENTAGE" ? "%" : " off"}`,
      status: offer.isActive ? "Active" : "Inactive",
      value: offer.discountType === "PERCENTAGE" ? `${offer.discountValue}%` : `₹${offer.discountValue.toLocaleString("en-IN")}`,
      date: offer.startsAt ? new Date(offer.startsAt).toLocaleDateString("en-IN") : "—",
    }));
  }
  if (section === "customers") {
    const { bookings } = await api.getAdminReservations();
    const customers = new Map<string, AdminBooking>();
    for (const booking of bookings) if (!customers.has(booking.guest_email.toLowerCase())) customers.set(booking.guest_email.toLowerCase(), booking);
    return [...customers.values()].map((booking) => ({ id: booking.guest_email, name: `${booking.guest_first_name} ${booking.guest_last_name}`.trim(), detail: booking.guest_email, status: "Guest", value: `${bookings.filter((item) => item.guest_email.toLowerCase() === booking.guest_email.toLowerCase()).length} reservations`, date: new Date(booking.created_at || booking.check_in_date).toLocaleString("en-IN") }));
  }
  if (section === "payments") {
    return (await api.getAdminPayments()).map((payment: AdminPayment) => {
      const billNo = payment.metadata?.billNumber || payment.metadata?.invoiceNumber;
      return {
        id: payment.id,
        name: payment.bookingCode,
        detail: `${billNo ? `Bill #${billNo} · ` : ""}${payment.paymentMethod || payment.provider}`,
        status: payment.status,
        value: `${payment.currency} ${payment.amount.toLocaleString("en-IN")}`,
        date: new Date(payment.createdAt).toLocaleDateString("en-IN"),
      };
    });
  }
  if (section === "reviews") return (await api.getAdminReviews()).map((review: AdminReview) => ({ id: review._id, name: review.userName, detail: `${review.hotelId} · ${review.title || review.comment}`, status: review.isHidden ? "Hidden" : review.isApproved ? "Published" : "Pending", value: `${review.rating} / 5`, date: new Date(review.createdAt).toLocaleDateString("en-IN"), review }));
  return null;
}

const createFields: Partial<Record<AdminSection, CreateField[]>> = {
  hotels: [
    { name: "name", label: "Hotel name", required: true },
    { name: "slug", label: "URL slug", placeholder: "Leave blank to generate from hotel name" },
    { name: "city", label: "City", required: true },
    { name: "location", label: "Location", required: true },
    { name: "latitude", label: "Latitude", type: "number" },
    { name: "longitude", label: "Longitude", type: "number" },
    { name: "category", label: "Category", required: true },
    { name: "basePrice", label: "Base price per night", type: "number", required: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "tag", label: "Tag", placeholder: "e.g. Beachfront" },
    { name: "offer", label: "Offer", placeholder: "e.g. 20% off" },
    { name: "rating", label: "Rating (0-5)", type: "number", min: 0, max: 5, step: 0.1 },
    { name: "reviewsCount", label: "Review count", type: "number", min: 0, step: 1 },
    { name: "amenities", label: "Amenities (comma-separated)", type: "list", placeholder: "Free Wi-Fi, Pool, Spa" },
    { name: "isActive", label: "Status", options: [{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }] },
    { name: "mainImageFile", label: "Cover image", type: "file" },
    { name: "galleryImagesFiles", label: "Gallery images", type: "file", multiple: true },
  ],
  rooms: [
    { name: "hotelId", label: "Hotel slug / ID", required: true },
    { name: "name", label: "Room name", required: true },
    { name: "description", label: "Description", type: "textarea" },
    { name: "price", label: "Price per night", type: "number", required: true, min: 0, step: 0.01 },
    { name: "capacity", label: "Guest capacity", type: "number", required: true, min: 1, step: 1 },
    { name: "totalInventory", label: "Room inventory", type: "number", required: true, min: 0, step: 1 },
    { name: "bedType", label: "Bed type", placeholder: "e.g. King" },
    { name: "roomSize", label: "Room size", placeholder: "e.g. 42 m²" },
    { name: "amenities", label: "Amenities (comma-separated)", type: "list", placeholder: "Balcony, Free Wi-Fi, Mini bar" },
    { name: "cancellationPolicy", label: "Cancellation policy", options: [{ value: "FREE_24_HOURS", label: "Free cancellation until 24 hours before check-in" }, { value: "FREE_48_HOURS", label: "Free cancellation until 48 hours before check-in" }, { value: "NON_REFUNDABLE", label: "Non-refundable" }] },
    { name: "paymentPolicy", label: "Payment timing", options: [{ value: "PAY_NOW", label: "Pay now" }, { value: "PAY_AT_PROPERTY", label: "Pay at the property" }] },
    { name: "isActive", label: "Status", options: [{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }] },
    { name: "imageFile", label: "Room image", type: "file" },
  ],
  reservations: [
    { name: "hotelId", label: "Hotel", required: true },
    { name: "roomTypeId", label: "Room type", required: true },
    { name: "checkInDate", label: "Check-in date", type: "date", required: true },
    { name: "checkOutDate", label: "Check-out date", type: "date", required: true },
    { name: "guestsCount", label: "Guests", type: "number", required: true },
    { name: "roomCount", label: "Rooms", type: "number", required: true },
    { name: "guestFirstName", label: "Guest first name", required: true },
    { name: "guestLastName", label: "Guest last name", required: true },
    { name: "guestEmail", label: "Guest email", type: "email", required: true },
    { name: "guestPhone", label: "Guest phone", type: "tel", required: true },
    { name: "specialRequests", label: "Special requests" },
  ],
  departments: [
    { name: "name", label: "Department name", required: true },
    { name: "description", label: "Description" },
  ],
  employees: [
    { name: "hotelId", label: "Hotel", required: true },
    { name: "departmentId", label: "Department", required: true },
    { name: "name", label: "Full name", required: true, placeholder: "e.g. Rahul Sharma" },
    { name: "email", label: "Email", type: "email", required: true, placeholder: "e.g. rahul@stayease.com" },
    { name: "phone", label: "Phone number", placeholder: "e.g. 9876543210" },
    { name: "position", label: "Position / Role", required: true, placeholder: "e.g. Front Desk Officer" },
    { name: "joiningDate", label: "Joining date", type: "date", required: true },
    { name: "salary", label: "Salary", type: "number", placeholder: "e.g. 35000" },
  ],
  housekeeping: [
    { name: "hotelId", label: "Hotel", required: true },
    { name: "roomNumber", label: "Room", required: true },
    { name: "taskDate", label: "Task date", type: "date", required: true },
    {
      name: "taskType",
      label: "Task type",
      options: [
        { value: "CLEAN", label: "Daily Clean" },
        { value: "CHECKOUT CLEAN", label: "Checkout Clean" },
        { value: "DEEP CLEAN", label: "Deep Clean" },
        { value: "INSPECTION", label: "Room Inspection" },
        { value: "REPAIR", label: "Maintenance / Repair" },
        { value: "TURNDOWN", label: "Evening Turndown" },
      ],
    },
    { name: "assignedTo", label: "Assigned employee" },
  ],
  offers: [
    { name: "code", label: "Offer code", required: true },
    { name: "name", label: "Offer name", required: true },
    { name: "description", label: "Description" },
    { name: "discountType", label: "Discount type", required: true, options: [{ value: "PERCENTAGE", label: "Percentage" }, { value: "FIXED", label: "Fixed amount" }] },
    { name: "discountValue", label: "Discount value", type: "number", required: true },
    { name: "startsAt", label: "Starts at", type: "date" },
    { name: "endsAt", label: "Ends at", type: "date" },
  ],
};

export function AdminWorkspace({ section }: { section: AdminSection }) {
  const [records, setRecords] = useState<AdminRecord[]>([]);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(sectionTabs[section]?.[0] ?? "Overview");
  const [selectedRoomDate, setSelectedRoomDate] = useState(() => localDateKey(new Date()));
  const [roomCalendarMonth, setRoomCalendarMonth] = useState(() => localDateKey(new Date()).slice(0, 7));
  const [roomOccupancyDays, setRoomOccupancyDays] = useState<AdminRoomOccupancyDay[]>([]);
  const [roomAvailabilityLoading, setRoomAvailabilityLoading] = useState(false);
  const [roomAvailabilityError, setRoomAvailabilityError] = useState("");
  const [roomAvailabilityUpdatedAt, setRoomAvailabilityUpdatedAt] = useState("");
  const [roomAvailabilityRefreshNonce, setRoomAvailabilityRefreshNonce] = useState(0);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<AdminRoom | null>(null);
  const content = sectionTitles[section];
  const live = ["hotels", "rooms", "reservations", "customers", "departments", "employees", "housekeeping", "offers", "payments", "reviews"].includes(section);
  const activeRoomTypeIds = useMemo(
    () => records.flatMap((row) => row.room?.isActive ? [row.room._id] : []).sort(),
    [records],
  );
  const activeRoomTypeIdsKey = activeRoomTypeIds.join(",");

  useEffect(() => {
    let active = true;
    setRecords([]);
    setNotice("");
    setLoadFailed(false);
    if (!live) return () => { active = false; };
    setLoading(true);
    loadLiveRecords(section)
      .then((rows) => {
        if (active && rows) {
          setRecords(rows);
          setLoadFailed(false);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadFailed(true);
          setNotice(error instanceof Error ? `Could not load ${content.title.toLowerCase()}: ${error.message}` : "Could not load records.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [section, live, content.title]);

  useEffect(() => {
    if (!live || section === "reservations") return;
    let active = true;
    const syncSection = async () => {
      try {
        const rows = await loadLiveRecords(section);
        if (active && rows) setRecords(rows);
      } catch { /* Preserve the current rows if a background refresh fails. */ }
    };
    const timer = window.setInterval(() => void syncSection(), 5000);
    window.addEventListener("focus", syncSection);
    window.addEventListener("stayease-reservations-updated", syncSection);
    const handleStorage = (event: StorageEvent) => { if (event.key === "stayease-reservations-updated-at") void syncSection(); };
    window.addEventListener("storage", handleStorage);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", syncSection);
      window.removeEventListener("stayease-reservations-updated", syncSection);
      window.removeEventListener("storage", handleStorage);
    };
  }, [section, live]);

  useEffect(() => {
    // The catalog does not need a live-inventory request. Live occupancy is
    // loaded only for the availability calendar and occupied/attention views.
    if (section !== "rooms" || tab === "All rooms") return;
    const roomTypeIds = activeRoomTypeIdsKey ? activeRoomTypeIdsKey.split(",") : [];
    if (!roomTypeIds.length) {
      setRoomOccupancyDays([]);
      setRoomAvailabilityError("");
      setRoomAvailabilityLoading(false);
      setRoomAvailabilityUpdatedAt("");
      return;
    }

    let active = true;
    let latestRequest = 0;
    const { startDate, endDate } = roomMonthRange(roomCalendarMonth);
    const refreshRoomOccupancy = async () => {
      const requestId = ++latestRequest;
      setRoomAvailabilityLoading(true);
      try {
        const days = await api.getAdminRoomOccupancyCalendar(roomTypeIds, startDate, endDate);
        const [year, monthNumber] = roomCalendarMonth.split("-").map(Number);
        const dayCount = new Date(year, monthNumber, 0).getDate();
        if (days.length !== roomTypeIds.length * dayCount) {
          throw new Error("The booking service returned incomplete room availability data.");
        }
        if (active && requestId === latestRequest) {
          setRoomOccupancyDays(days);
          setRoomAvailabilityError("");
          setRoomAvailabilityUpdatedAt(new Date().toLocaleTimeString("en-IN"));
        }
      } catch (error) {
        if (active && requestId === latestRequest) {
          setRoomAvailabilityError(error instanceof Error ? error.message : "The booking service could not be reached.");
        }
      } finally {
        if (active && requestId === latestRequest) setRoomAvailabilityLoading(false);
      }
    };
    const timer = window.setInterval(() => void refreshRoomOccupancy(), 30_000);
    window.addEventListener("focus", refreshRoomOccupancy);
    window.addEventListener("stayease-reservations-updated", refreshRoomOccupancy);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === "stayease-reservations-updated-at") void refreshRoomOccupancy();
    };
    window.addEventListener("storage", handleStorage);
    void refreshRoomOccupancy();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshRoomOccupancy);
      window.removeEventListener("stayease-reservations-updated", refreshRoomOccupancy);
      window.removeEventListener("storage", handleStorage);
    };
  }, [section, tab, activeRoomTypeIdsKey, roomCalendarMonth, roomAvailabilityRefreshNonce]);

  const roomOccupancyByKey = useMemo(
    () => new Map(roomOccupancyDays.map((day) => [`${day.roomTypeId}\u0000${day.date}`, day.bookedInventory])),
    [roomOccupancyDays],
  );
  const activeRoomRecords = useMemo(
    () => records.flatMap((row) => row.room?.isActive ? [row.room] : []),
    [records],
  );
  const roomDisplayRecords = useMemo(() => {
    if (section !== "rooms") return records;
    if (tab === "All rooms") return records;
    return records.map((row) => {
      const room = row.room;
      if (!room) return row;
      if (!room.isActive) {
        return {
          ...row,
          status: "Inactive",
          value: `${room.totalInventory} rooms · ₹${room.price.toLocaleString("en-IN")} / night`,
          date: formatRoomDate(selectedRoomDate),
        };
      }
      const booked = roomOccupancyByKey.get(`${room._id}\u0000${selectedRoomDate}`);
      if (booked === undefined) {
        return {
          ...row,
          status: roomAvailabilityError ? "Availability unavailable" : "Loading availability",
          value: roomAvailabilityError ? "Live booking data unavailable" : "Checking live bookings…",
          date: formatRoomDate(selectedRoomDate),
        };
      }
      const available = Math.max(0, room.totalInventory - booked);
      const status = room.totalInventory <= 0
        ? "Needs attention"
        : booked === 0
          ? "Available"
          : available === 0
            ? "Occupied"
            : "Partially occupied";
      return {
        ...row,
        status,
        roomInventory: { booked, available, total: room.totalInventory },
        value: `${booked} occupied · ${available} available of ${room.totalInventory} · ₹${room.price.toLocaleString("en-IN")} / night`,
        date: formatRoomDate(selectedRoomDate),
      };
    });
  }, [records, section, tab, selectedRoomDate, roomOccupancyByKey, roomAvailabilityError]);

  const roomInventorySummary = (date: string) => {
    let booked = 0;
    let total = 0;
    let complete = activeRoomRecords.length > 0;
    for (const room of activeRoomRecords) {
      total += room.totalInventory;
      const roomBooked = roomOccupancyByKey.get(`${room._id}\u0000${date}`);
      if (roomBooked === undefined) {
        complete = false;
      } else {
        booked += roomBooked;
      }
    }
    return {
      booked,
      total,
      available: Math.max(0, total - booked),
      complete,
    };
  };
  const selectedRoomSummary = roomInventorySummary(selectedRoomDate);
  const todayDate = localDateKey(new Date());
  const todayMonth = todayDate.slice(0, 7);
  const calendarDates = roomCalendarDates(roomCalendarMonth);
  const roomCalendarMonthLabel = new Date(`${roomCalendarMonth}-01T00:00:00`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  useEffect(() => {
    if (selectedRoomDate < todayDate) {
      setSelectedRoomDate(todayDate);
      if (roomCalendarMonth < todayMonth) setRoomCalendarMonth(todayMonth);
    }
  }, [selectedRoomDate, roomCalendarMonth, todayDate, todayMonth]);

  const filtered = useMemo(
    () => roomDisplayRecords.filter((row) => {
      if (section === "rooms") {
        const inventory = row.roomInventory;
        const matchesTab = tab === "Available"
          ? Boolean(inventory && inventory.available > 0)
          : tab === "Occupied"
            ? Boolean(inventory && inventory.booked > 0)
            : tab === "Needs attention"
              ? !row.room?.isActive || !row.room || row.room.totalInventory <= 0 || (!inventory && Boolean(roomAvailabilityError))
              : true;
        if (!matchesTab) return false;
      }
      return `${row.id} ${row.name} ${row.detail} ${row.status} ${row.value}`.toLowerCase().includes(query.toLowerCase());
    }),
    [roomDisplayRecords, query, section, tab],
  );

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [section, query, tab]);

  const paginatedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  function onAction() {
    if (!canPerform(api.getUser(), section as AdminModule, "create")) {
      setNotice("You do not have permission to create records in this module.");
      return;
    }
    if (live) {
      setCreateOpen(true);
      setNotice("");
    } else if (section === "reviews") {
      setTab("Needs reply");
    } else {
      setNotice(`${content.title} is not connected to a create API. No record was saved.`);
    }
  }

  async function moderateReview(row: AdminRecord, change: { isApproved?: boolean; isHidden?: boolean } | "delete") {
    if (!row.review) return;
    if (change === "delete" && !window.confirm(`Permanently remove this review by ${row.review.userName}?`)) return;
    try {
      if (change === "delete") await api.deleteAdminReview(row.id);
      else await api.updateAdminReview(row.id, change);
      setRecords((current) => current.filter((item) => item.id !== row.id || change !== "delete").map((item) => {
        if (item.id !== row.id || !item.review || change === "delete") return item;
        const review = { ...item.review, ...change };
        return { ...item, review, status: review.isHidden ? "Hidden" : review.isApproved ? "Published" : "Pending" };
      }));
      setNotice(change === "delete" ? "Review removed." : change.isApproved ? "Review published." : change.isHidden ? "Review hidden." : "Review updated.");
    } catch (error) {
      setNotice(error instanceof Error ? `Could not update review: ${error.message}` : "Could not update review.");
    }
  }

  async function submitCreate(data: Record<string, unknown>, files: Record<string, File[]> = {}) {
    if (!canPerform(api.getUser(), section as AdminModule, "create")) {
      setNotice("You do not have permission to create records in this module.");
      return;
    }
    let createdRecord: AdminRecord | undefined;
    try {
      if (section === "hotels") {
        const payload = { ...data };
        const cover = files.mainImageFile?.[0];
        if (cover) payload.mainImage = (await api.uploadHotelImage(cover)).url;
        const galleryFiles = files.galleryImagesFiles || [];
        if (galleryFiles.length) {
          payload.galleryImages = await Promise.all(galleryFiles.map(async (file) => (await api.uploadHotelImage(file)).url));
        }
        await api.createHotel(payload);
      } else if (section === "rooms") {
        const payload = { ...data };
        const image = files.imageFile?.[0];
        if (image) payload.image = (await api.uploadRoomImage(image)).url;
        await api.createRoom(payload);
      }
      else if (section === "reservations") {
        const [hotels, rooms] = await Promise.all([api.getAdminHotels(), api.getAdminRooms()]);
        const hotel = hotels.find((item) => item.slug === data.hotelId || item._id === data.hotelId);
        const room = rooms.find((item) => item._id === data.roomTypeId);
        if (!hotel || !room) throw new Error("Select an existing hotel and room type.");
        if (room.hotelId !== hotel.slug && room.hotelId !== hotel._id) throw new Error("The selected room does not belong to the selected hotel.");
        const result = await api.holdRoom({
          hotelId: hotel.slug || hotel._id,
          hotelName: hotel.name,
          roomTypeId: room._id,
          roomTypeName: room.name,
          checkInDate: String(data.checkInDate),
          checkOutDate: String(data.checkOutDate),
          guestsCount: Number(data.guestsCount),
          roomCount: Number(data.roomCount),
          guestFirstName: String(data.guestFirstName),
          guestLastName: String(data.guestLastName),
          guestEmail: String(data.guestEmail),
          guestPhone: String(data.guestPhone),
          specialRequests: typeof data.specialRequests === "string" ? data.specialRequests : undefined,
        });
        if (!result.success) throw new Error(result.message);
        createdRecord = {
          id: result.data.bookingCode,
          name: `${data.guestFirstName} ${data.guestLastName}`,
          detail: `${hotel.name} · ${room.name}`,
          status: "PENDING PAYMENT",
          value: `₹${result.data.totalPrice.toLocaleString("en-IN")}`,
          date: new Date().toLocaleDateString("en-IN"),
        };
      }
      else if (section === "departments") await api.createDepartment(data);
      else if (section === "employees") {
        const hotels = await api.getAdminHotels();
        const hotel = hotels.find((h) => (h.slug || h._id) === data.hotelId || h._id === data.hotelId || h.slug === data.hotelId);
        const created = await api.createEmployee({
          ...data,
          hotelName: hotel ? hotel.name : undefined,
        });
        createdRecord = {
          id: created.employeeCode || created.id,
          name: created.name,
          detail: `${created.department?.name || created.departmentId} · ${created.email}`,
          status: created.isActive ? "Active" : "Inactive",
          value: created.position,
          date: new Date().toLocaleDateString("en-IN"),
        };
      }
      else if (section === "housekeeping") await api.createHousekeepingTask(data);
      else if (section === "offers") await api.createOffer(data);
    } catch (error) {
      setNotice(error instanceof Error ? `Could not create record: ${error.message}` : "Could not create record.");
      return;
    }

    setCreateOpen(false);
    if (createdRecord) setRecords((rows) => [createdRecord as AdminRecord, ...rows]);
    setNotice("Record saved to the service database.");
    setLoading(true);
    try {
      const rows = await loadLiveRecords(section);
      if (rows) setRecords(rows);
    } catch (error) {
      setLoadFailed(true);
      setNotice(error instanceof Error ? `Record saved, but the list could not be refreshed: ${error.message}` : "Record saved, but the list could not be refreshed.");
    } finally {
      setLoading(false);
    }
  }

  async function submitRoomEdit(data: Record<string, unknown>, files: Record<string, File[]>) {
    if (!canPerform(api.getUser(), "rooms", "edit")) {
      setNotice("You do not have permission to edit room records.");
      return;
    }
    try {
      if (!editingRoom) throw new Error("The room being edited is no longer available.");
      const payload = { ...data };
      const image = files.imageFile?.[0];
      if (image) payload.image = (await api.uploadRoomImage(image)).url;
      await api.updateRoom(editingRoom._id, payload);
    } catch (error) {
      setNotice(error instanceof Error ? `Could not update room: ${error.message}` : "Could not update room.");
      return;
    }

    const updatedName = editingRoom?.name || "Room";
    setEditingRoom(null);
    setNotice(`${updatedName} updated.`);
    setLoading(true);
    try {
      setRecords((await loadLiveRecords("rooms")) || []);
    } catch (error) {
      setNotice(error instanceof Error
        ? `Room updated, but the list could not be refreshed: ${error.message}`
        : "Room updated, but the list could not be refreshed.");
    } finally {
      setLoading(false);
    }
  }

  async function onRecordAction(row: AdminRecord) {
    const action = section === "housekeeping" ? "edit" : "delete";
    if (section === "departments" && !isSuperAdmin) {
      setNotice("Only a system administrator can manage the shared department list.");
      return;
    }
    if (!canPerform(api.getUser(), section as AdminModule, action)) {
      setNotice(`You do not have permission to ${action} records in this module.`);
      return;
    }
    if (!live) {
      setNotice(`Selected ${row.name}.`);
      return;
    }

    if (section !== "housekeeping") {
      const confirmation = section === "departments"
        ? `Deactivate ${row.name} for every property? Employees assigned to it will keep their department history.`
        : `Remove ${row.name} from this workspace?`;
      if (!window.confirm(confirmation)) return;
      try {
        if (section === "hotels") await api.deleteHotel(row.id);
        else if (section === "rooms") await api.deleteRoom(row.id);
        else if (section === "departments") await api.deleteDepartment(row.id);
        else if (section === "employees") await api.deleteEmployee(row.id);
        else if (section === "offers") await api.deleteOffer(row.id);
        setNotice(section === "departments"
          ? `${row.name} deactivated for all properties.`
          : `${row.name} removed.`);
      } catch (error) {
        setNotice(error instanceof Error ? `Could not remove record: ${error.message}` : "Could not remove record.");
        return;
      }
      try {
        setRecords((await loadLiveRecords(section)) || []);
      } catch (error) {
        setNotice(error instanceof Error ? `Record removed, but the list could not be refreshed: ${error.message}` : "Record removed, but the list could not be refreshed.");
      }
      return;
    }

    const transitions: Record<string, string> = {
      DIRTY: "IN_PROGRESS",
      "IN PROGRESS": "CLEAN",
      CLEAN: "INSPECTED",
      INSPECTED: "DIRTY",
      MAINTENANCE: "DIRTY",
    };
    const nextStatus = transitions[row.status.toUpperCase()];
    if (!nextStatus) return;
    try {
      await api.updateHousekeepingTask(row.id, { status: nextStatus });
      setNotice(`${row.name} marked ${nextStatus.toLowerCase().replaceAll("_", " ")}.`);
    } catch (error) {
      setNotice(error instanceof Error ? `Could not update task: ${error.message}` : "Could not update task.");
      return;
    }
    try {
      setRecords((await loadLiveRecords(section)) || []);
    } catch (error) {
      setNotice(error instanceof Error ? `Task updated, but the list could not be refreshed: ${error.message}` : "Task updated, but the list could not be refreshed.");
    }
  }

  const user = api.getUser();
  const effectiveMatrix = getEffectivePermissions(user);
  const isSuperAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isHrSection = ["payroll", "holidays", "leave", "attendance", "letters"].includes(section);
  const modPerm = effectiveMatrix[(section === "guest-requests"
    ? "housekeeping"
    : isHrSection
      ? "employees"
      : section === "restaurant-dining"
        ? "restaurants"
        : section === "restaurant-front-desk"
          ? "restaurantFrontDesk"
        : section === "restaurant-orders"
          ? "restaurantOrders"
        : section === "restaurant-payments"
          ? "restaurantPayments"
        : section) as AdminModule] || {
    view: false,
    create: false,
    edit: false,
    delete: false,
  };

  // Profile is universally accessible to any authenticated staff/admin
  if (section === "profile") {
    return <ProfileWorkspace />;
  }

  if (["my-attendance", "my-leave", "my-letters", "my-payslips"].includes(section)) {
    return <EmployeeSelfServiceWorkspace section={section as "my-attendance" | "my-leave" | "my-letters" | "my-payslips"} />;
  }

  const userRole = String(user?.role || "").toUpperCase();
  const hasHrManagementRole = ["ADMIN", "SUPER_ADMIN", "HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER", "HR", "HR_ADMIN"].includes(userRole);

  // Check section view access
  const hasViewAccess = isSuperAdmin || (
    section === "settings" ? isSuperAdmin :
      isHrSection ? hasHrManagementRole || Boolean(modPerm.view && (modPerm.create || modPerm.edit)) :
      section === "audit" ? isSuperAdmin || Boolean(effectiveMatrix.reports?.view) :
        section === "notifications" ? Object.values(effectiveMatrix).some((p) => p && p.view) :
          Boolean(modPerm.view)
  );

  if (!hasViewAccess) {
    const firstAllowed = ADMIN_MODULES.find((m) => effectiveMatrix[m.id]?.view);
    return (
      <div
        className="admin-panel"
        style={{
          padding: "48px 24px",
          textAlign: "center",
          maxWidth: "600px",
          margin: "40px auto",
          borderRadius: "8px",
          border: "1px solid #E5EBE7",
          backgroundColor: "#FFFFFF",
        }}
      >
        <div
          style={{
            width: "52px",
            height: "52px",
            borderRadius: "50%",
            backgroundColor: "#FEE2E2",
            color: "#991B1B",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 16px",
            fontSize: "24px",
            fontWeight: "bold",
          }}
        >
          ✕
        </div>
        <h2 style={{ fontSize: "18px", color: "#111827", marginBottom: "8px", fontWeight: 700 }}>Access Restricted</h2>
        <p style={{ color: "#617169", fontSize: "13px", lineHeight: 1.5, marginBottom: "20px" }}>
          Your account does not have permission to view the <strong style={{ color: "#111827" }}>{content.title}</strong> module.
          You only have access to your assigned modules.
        </p>
        <div style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
          {firstAllowed && (
            <Link
              href={firstAllowed.id === "dashboard" ? "/admin" : `/admin/${firstAllowed.id}`}
              className="admin-primary-button"
              style={{ textDecoration: "none" }}
            >
              Go to {firstAllowed.label} →
            </Link>
          )}
          <Link href="/admin/profile" className="admin-secondary-button" style={{ textDecoration: "none" }}>
            My Profile
          </Link>
        </div>
      </div>
    );
  }

  if (section === "guest-requests") return <GuestRequestsWorkspace />;

  if (section === "dashboard") {
    return <Dashboard />;
  }

  if (section === "reports") return <Reports />;

  if (section === "payments") return <PaymentsWorkspace />;

  if (section === "reservations") return <ReservationsWorkspace />;

  if (section === "housekeeping") return <HousekeepingWorkspace />;

  if (section === "employees") return <EmployeesWorkspace />;
  if (["payroll", "holidays", "leave", "attendance", "letters"].includes(section)) {
    return <HrWorkspace section={section as "payroll" | "holidays" | "leave" | "attendance" | "letters"} />;
  }

  if (section === "roles") return <RolesWorkspace />;

  if (section === "restaurants") return <RestaurantsWorkspace />;
  if (section === "restaurant-dining") return <RestaurantDiningWorkspace />;
  if (section === "restaurant-front-desk") return <RestaurantFrontDeskWorkspace />;
  if (section === "restaurant-orders") return <RestaurantOrdersWorkspace />;
  if (section === "restaurant-payments") return <RestaurantOrderPaymentsWorkspace />;

  if (section === "settings") {
    return (
      <>
        <PageHeader section={section} notice={notice} onAction={onAction} actionAvailable={false} />
        <section className="admin-panel admin-table-panel">
          <div className="admin-empty">Workspace settings are not connected to persistent storage. No sample settings are shown or saved.</div>
        </section>
      </>
    );
  }

  const actionAvailable = Boolean(createFields[section]) && (isSuperAdmin || modPerm.create) &&
    (section !== "departments" || isSuperAdmin);
  const isRoomAvailabilityCalendarView = section === "rooms" && tab === "Available";
  const roomPanelTitle = section === "rooms" && tab !== "All rooms" ? `${tab} rooms` : `All ${content.title.toLowerCase()}`;
  const unsupportedMessage: Partial<Record<AdminSection, string>> = {
    customers: "Guest records are derived from persisted reservations.",
    roles: "Custom role and permission records are not implemented in the auth database yet.",
    notifications: "Notification history is currently held in service memory and is not persisted. No sample history is shown.",
    audit: "No persistent audit-log API is connected here.",
  };

  const handleExportExcel = () => {
    if (!filtered || filtered.length === 0) {
      setNotice(`No ${content.title.toLowerCase()} records to export.`);
      return;
    }
    const headers = [
      "ID",
      section === "customers" ? "Guest Name" : "Name",
      "Details",
      "Status",
      section === "hotels" ? "Rating" : "Value",
      "Updated Date",
    ];
    const rows = filtered.map((r) => [
      r.id,
      r.name,
      r.detail,
      r.status,
      r.value,
      r.date,
    ]);
    const dateStr = new Date().toISOString().split("T")[0];
    exportToExcel({
      filename: `${section}_export_${dateStr}`,
      sheetName: content.title.slice(0, 31),
      headers,
      rows,
    });
    setNotice(`Exported ${filtered.length} ${content.title.toLowerCase()} records to Excel.`);
  };

  return (
    <>
      <PageHeader
        section={section}
        notice={notice}
        onAction={onAction}
        actionAvailable={actionAvailable}
        onExportExcel={handleExportExcel}
      />
      {section === "departments" && notice && (
        <div className="admin-inline-notice" role="status">{notice}</div>
      )}
      {live && <Stats section={section} records={roomDisplayRecords} unavailable={loadFailed} />}
      {unsupportedMessage[section] && <div className="admin-inline-notice" role="status">{unsupportedMessage[section]}</div>}
      <section className="admin-panel admin-table-panel">
        <div className="admin-panel-heading">
          <div>
            <h2>{roomPanelTitle}</h2>
            <p>
              {isRoomAvailabilityCalendarView
                ? "Select a date to review live room availability."
                : <>Showing {filtered.length === 0 ? "0" : `${(currentPage - 1) * pageSize + 1}–${Math.min(filtered.length, currentPage * pageSize)}`} of {formatNumber(filtered.length)} database record{filtered.length === 1 ? "" : "s"}{filtered.length !== records.length ? ` (filtered from ${records.length} total)` : ""}</>}
            </p>
          </div>
        </div>
        {sectionTabs[section] && (
          <div className="admin-tabs" role="tablist" aria-label={`${content.title} views`}>
            {sectionTabs[section]?.map((item) => <button key={item} type="button" role="tab" aria-selected={tab === item} className={tab === item ? "is-selected" : ""} onClick={() => setTab(item)}>{item}</button>)}
          </div>
        )}
        {isRoomAvailabilityCalendarView && (
          <div className="mx-4 mb-5 rounded-2xl border border-slate-200 bg-white p-4 md:mx-6 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Room availability calendar</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Live inventory for {formatNumber(activeRoomRecords.length)} active room type{activeRoomRecords.length === 1 ? "" : "s"}.
                  {roomAvailabilityUpdatedAt ? ` Updated ${roomAvailabilityUpdatedAt}.` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setRoomAvailabilityRefreshNonce((value) => value + 1)}
                  disabled={roomAvailabilityLoading || activeRoomRecords.length === 0}
                >
                  {roomAvailabilityLoading ? "Refreshing…" : "Refresh"}
                </button>
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => {
                    setRoomCalendarMonth(todayMonth);
                    setSelectedRoomDate(todayDate);
                  }}
                  disabled={roomCalendarMonth === todayMonth && selectedRoomDate === todayDate}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="admin-secondary-button"
                  aria-label="Previous month"
                  onClick={() => {
                    const shifted = shiftRoomMonth(roomCalendarMonth, selectedRoomDate, -1);
                    setRoomCalendarMonth(shifted.month);
                    setSelectedRoomDate(shifted.date);
                  }}
                  disabled={roomCalendarMonth <= todayMonth}
                >
                  ←
                </button>
                <strong className="min-w-32 text-center text-sm text-slate-800">{roomCalendarMonthLabel}</strong>
                <button
                  type="button"
                  className="admin-secondary-button"
                  aria-label="Next month"
                  onClick={() => {
                    const shifted = shiftRoomMonth(roomCalendarMonth, selectedRoomDate, 1);
                    setRoomCalendarMonth(shifted.month);
                    setSelectedRoomDate(shifted.date);
                  }}
                >
                  →
                </button>
              </div>
            </div>
            {roomAvailabilityError && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
                Live room availability could not refresh: {roomAvailabilityError}
                {roomOccupancyDays.length ? " Showing the last successful inventory result." : ""}
              </p>
            )}
            {activeRoomRecords.length === 0 ? (
              <div className="admin-empty mt-4">
                {loading ? "Loading room types…" : "No active room types are available to calculate occupancy."}
              </div>
            ) : (
              <>
                <div className="mt-4 overflow-x-auto">
                  <div className="min-w-[560px]">
                    <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
                        <div key={weekday} className="py-2">{weekday}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-2">
                      {calendarDates.map((date, index) => {
                        if (!date) return <span key={`blank-${index}`} aria-hidden="true" />;
                        const summary = roomInventorySummary(date);
                        const isPast = date < todayDate;
                        const selected = date === selectedRoomDate;
                        return (
                          <button
                            key={date}
                            type="button"
                            aria-label={`${formatRoomDate(date)}: ${isPast ? "past date" : summary.complete ? `${summary.booked} occupied, ${summary.available} available` : "availability loading"}`}
                            aria-pressed={selected}
                            disabled={isPast}
                            onClick={() => setSelectedRoomDate(date)}
                            className={`min-h-[82px] rounded-xl border p-2 text-left transition ${
                              selected
                                ? "border-emerald-700 bg-emerald-50 ring-1 ring-emerald-700"
                                : isPast
                                  ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300"
                                  : "border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50/50"
                            }`}
                          >
                            <span className="block text-sm font-semibold">{Number(date.slice(-2))}</span>
                            {isPast ? (
                              <span className="mt-2 block text-xs text-slate-400">Past</span>
                            ) : summary.complete ? (
                              <>
                                <span className="mt-2 block text-xs font-medium text-emerald-800">{summary.available} free</span>
                                <span className="block text-xs text-slate-500">{summary.booked} occupied</span>
                              </>
                            ) : (
                              <span className="mt-2 block text-xs text-slate-400">
                                {roomAvailabilityError ? "Unavailable" : "Loading…"}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <p className="mt-4 text-sm text-slate-600" aria-live="polite">
                  <strong>{formatRoomDate(selectedRoomDate)}:</strong>{" "}
                  {selectedRoomSummary.complete
                    ? `${selectedRoomSummary.booked} occupied · ${selectedRoomSummary.available} available of ${selectedRoomSummary.total} rooms`
                    : roomAvailabilityError
                      ? "Live availability is unavailable for this date."
                      : "Loading live availability for this date…"}
                  {" "}Confirmed, checked-in, and active payment-hold reservations count as occupied; checkout dates are available.
                </p>
              </>
            )}
          </div>
        )}
        {!isRoomAvailabilityCalendarView && <>
        <div className="admin-table-tools">
          <label className="admin-table-search">⌕<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${content.title.toLowerCase()}...`} /></label>
        </div>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th><input type="checkbox" aria-label="Select all rows" /></th><th>{section === "rooms" || section === "hotels" ? "IMAGE" : "ID"}</th><th>{section === "customers" ? "GUEST" : "NAME"}</th><th>DETAILS</th><th>STATUS</th><th>{section === "hotels" ? "RATING" : "VALUE"}</th><th>{section === "rooms" ? "AVAILABILITY DATE" : "UPDATED"}</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{loading ? <tr><td colSpan={8}>Loading records…</td></tr> : paginatedRows.map((row) => (
              <tr key={row.id}>
                <td><input type="checkbox" aria-label={`Select ${row.name}`} /></td>
                <td className={section === "rooms" || section === "hotels" ? "admin-image-cell" : "admin-id"}>
                  {section === "rooms" || section === "hotels" ? (
                    row.image
                      ? <img className="admin-thumbnail" src={row.image} alt={`${row.name} ${section === "hotels" ? "hotel" : "room"}`} loading="lazy" />
                      : <span className="admin-thumbnail-empty" role="img" aria-label={`No ${section === "hotels" ? "hotel" : "room"} image available`}>No image</span>
                  ) : row.id}
                </td>
                <td>
                  {section === "hotels" && (isSuperAdmin || modPerm.edit) ? (
                    <Link href={`/admin/hotels/${encodeURIComponent(row.id)}`} className="admin-row-name">{row.name}</Link>
                  ) : (
                    <strong className="admin-row-name">{row.name}</strong>
                  )}
                </td>
                <td className="admin-detail-cell">{row.detail}</td>
                <td><StatusBadge status={row.status} /></td>
                <td className="admin-value-cell">{row.value}</td>
                <td className="admin-date-cell">{row.date}</td>
                <td>
                  {section === "reviews" && row.review && (isSuperAdmin || modPerm.edit) ? (
                    <div className="flex flex-wrap gap-1">
                      {!row.review.isApproved && <button className="admin-row-menu" type="button" onClick={() => void moderateReview(row, { isApproved: true, isHidden: false })}>Approve</button>}
                      {row.review.isApproved && !row.review.isHidden && <button className="admin-row-menu" type="button" onClick={() => void moderateReview(row, { isHidden: true })}>Hide</button>}
                      {(row.review.isHidden || row.review.isApproved) && <button className="admin-row-menu" type="button" onClick={() => void moderateReview(row, { isHidden: false, isApproved: true })}>Restore</button>}
                    </div>
                  ) : null}
                  {section === "reviews" && row.review && (isSuperAdmin || modPerm.delete) ? (
                    <button className="admin-row-menu" type="button" onClick={() => void moderateReview(row, "delete")}>Delete</button>
                  ) : null}
                  {section === "rooms" && (isSuperAdmin || modPerm.edit) ? (
                    <button className="admin-row-menu" type="button" onClick={() => {
                      if (!canPerform(api.getUser(), "rooms", "edit")) {
                        setNotice("You do not have permission to edit room records.");
                      } else if (row.room) setEditingRoom(row.room);
                      else setNotice(`Could not edit ${row.name}: room details are unavailable.`);
                    }}>
                      Edit
                    </button>
                  ) : null}
                  {(["hotels", "rooms", "departments", "offers"] as string[]).includes(section) && modPerm.delete ? (
                    <button className="admin-row-menu" type="button" aria-label={`Actions for ${row.name}`} onClick={() => void onRecordAction(row)}>
                      Remove
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}</tbody>
          </table>
          {!loading && filtered.length === 0 && (
            <div className="admin-empty">
              {loadFailed ? (
                <div>
                  <p>Could not load {content.title.toLowerCase()}. {notice || "Check the service connection."}</p>
                  <p style={{ marginTop: "12px" }}>
                    <Link
                      href="/admin/login?relogin=1"
                      className="admin-primary-button"
                      style={{ fontSize: "12px", padding: "6px 14px", textDecoration: "none", display: "inline-block" }}
                    >
                      Sign In Again as Admin
                    </Link>
                  </p>
                </div>
              ) : query ? (
                `No database records match “${query}”.`
              ) : section === "rooms" && tab !== "All rooms" ? (
                `No rooms match the ${tab.toLowerCase()} filter for ${formatRoomDate(selectedRoomDate)}.`
              ) : live ? (
                `No ${content.title.toLowerCase()} have been saved yet. Use “${content.action}” to add the first record.`
              ) : (
                unsupportedMessage[section] || `No ${content.title.toLowerCase()} are stored.`
              )}
            </div>
          )}
        </div>
        <AdminPagination
          currentPage={currentPage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
          itemLabel={`${content.title.toLowerCase()} records`}
        />
        </>}
      </section>
      {section === "hotels" && <div className="admin-footnote">StayEase Admin · All times in property local time</div>}
      {createOpen && (
        <CreateRecordDialog
          section={section}
          fields={createFields[section] || []}
          onClose={() => setCreateOpen(false)}
          onSubmit={(data, files) => void submitCreate(data, files)}
        />
      )}
      {editingRoom && (
        <CreateRecordDialog
          section="rooms"
          fields={createFields.rooms || []}
          initialValues={editingRoom}
          currentImage={editingRoom.image}
          title={`Edit ${editingRoom.name}`}
          submitLabel="Save changes"
          includeEmptyValues
          onClose={() => setEditingRoom(null)}
          onSubmit={(data, files) => void submitRoomEdit(data, files)}
        />
      )}
    </>
  );
}

function PageHeader({
  section,
  notice,
  onAction,
  actionAvailable = true,
  onExportExcel,
}: {
  section: AdminSection;
  notice: string;
  onAction: () => void;
  actionAvailable?: boolean;
  onExportExcel?: () => void;
}) {
  const content = sectionTitles[section];
  return (
    <div className="admin-page-heading">
      <div><div className="admin-eyebrow">WORKSPACE&nbsp; / &nbsp;{content.title.toUpperCase()}</div><h1>{content.title}</h1><p>{content.subtitle}</p></div>
      <div className="admin-heading-actions">
        {onExportExcel ? (
          <button
            type="button"
            className="admin-secondary-button"
            onClick={onExportExcel}
            title="Export to Excel (.xlsx)"
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <DownloadIcon size={13} /> <span>Export to Excel</span>
          </button>
        ) : (
          <button type="button" className="admin-secondary-button" onClick={() => window.print()}>↓ <span>Export</span></button>
        )}
        {actionAvailable && (
          <button type="button" className="admin-primary-button" onClick={onAction}>
            ＋ {content.action}
          </button>
        )}
        {notice && <span className="admin-action-notice" role="status">{notice}</span>}
      </div>
    </div>
  );
}

function Stats({
  section,
  records,
  cards: suppliedCards,
  unavailable = false,
}: {
  section: AdminSection;
  records?: AdminRecord[];
  cards?: { label: string; value: string; note: string }[];
  unavailable?: boolean;
}) {
  let cards = suppliedCards;
  if (!cards && records && ["hotels", "rooms", "reservations", "departments", "employees", "housekeeping", "offers"].includes(section)) {
    const inactiveStatuses = ["INACTIVE", "CANCELLED", "EXPIRED", "CHECKED OUT"];
    const active = records.filter((row) => !inactiveStatuses.includes(row.status.toUpperCase())).length;
    cards = unavailable
      ? [
        { label: "Total records", value: "Unavailable", note: "Service connection failed" },
        { label: "Active", value: "Unavailable", note: "Service connection failed" },
        { label: "Inactive", value: "Unavailable", note: "Service connection failed" },
        { label: "Latest record", value: "Unavailable", note: "Service connection failed" },
      ]
      : [
        { label: "Total records", value: formatNumber(records.length), note: "Stored in service database" },
        { label: "Active", value: formatNumber(active), note: "From returned records" },
        { label: "Inactive", value: formatNumber(records.length - active), note: "From returned records" },
        { label: "Latest record", value: records[0]?.date || "—", note: records.length ? "Created date" : "No records yet" },
      ];
  }
  if (!cards) return null;
  return <div className="admin-stats-grid">{cards.map((stat, index) => <div key={stat.label} className="admin-stat-card"><div className="admin-stat-top"><span>{stat.label}</span><span className={`admin-stat-icon tone-${index % 4}`}>{["↗", "⌂", "▤", "◷"][index % 4]}</span></div><strong>{stat.value}</strong><small>{stat.note}</small></div>)}</div>;
}

type CreateField = {
  name: string;
  label: string;
  type?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  pattern?: string;
  title?: string;
  multiple?: boolean;
};

function CreateRecordDialog({
  section,
  fields,
  initialValues,
  currentImage,
  title,
  submitLabel,
  includeEmptyValues = false,
  onClose,
  onSubmit,
}: {
  section: AdminSection;
  fields: CreateField[];
  initialValues?: Partial<AdminRoom>;
  currentImage?: string;
  title?: string;
  submitLabel?: string;
  includeEmptyValues?: boolean;
  onClose: () => void;
  onSubmit: (data: Record<string, unknown>, files: Record<string, File[]>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    if (initialValues) {
      return Object.fromEntries(fields
        .filter((field) => field.type !== "file")
        .map((field) => {
          const value = initialValues[field.name as keyof AdminRoom];
          return [field.name, Array.isArray(value) ? value.join(", ") : value == null ? "" : String(value)];
        }));
    }
    if (section === "housekeeping") {
      return { taskDate: new Date().toISOString().slice(0, 10), taskType: "CLEAN", priority: "NORMAL" };
    }
    if (section === "hotels" || section === "rooms") return { isActive: "true" };
    return {} as Record<string, string>;
  });
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [lookupOptions, setLookupOptions] = useState<Record<string, { value: string; label: string }[]>>({});
  const [lookupErrors, setLookupErrors] = useState<string[]>([]);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [reservationHotels, setReservationHotels] = useState<AdminHotel[]>([]);
  const [reservationRooms, setReservationRooms] = useState<AdminRoom[]>([]);
  const [employeeDepartments, setEmployeeDepartments] = useState<AdminDepartment[]>([]);
  const [housekeepingHotels, setHousekeepingHotels] = useState<AdminHotel[]>([]);
  const [housekeepingRooms, setHousekeepingRooms] = useState<AdminRoom[]>([]);
  const [housekeepingReservations, setHousekeepingReservations] = useState<AdminBooking[]>([]);

  useEffect(() => {
    let active = true;
    const lookups: [string, string, Promise<{ value: string; label: string }[]>][] = [];
    if (section === "rooms") {
      lookups.push(["hotelId", "hotels", api.getAdminHotels().then((rows) =>
        rows.filter((hotel) => section !== "rooms" || initialValues || hotel.isActive).map((hotel) => ({ value: hotel.slug || hotel._id, label: `${hotel.name} · ${hotel.city}` })),
      )]);
    }
    if (section === "reservations") {
      lookups.push(["hotelId", "hotels", api.getAdminHotels().then((rows) => {
        if (active) setReservationHotels(rows);
        return rows.map((hotel) => ({ value: hotel.slug || hotel._id, label: `${hotel.name} · ${hotel.city}` }));
      })]);
      lookups.push(["roomTypeId", "room types", api.getAdminRooms().then((rows) => {
        if (active) setReservationRooms(rows);
        return rows.map((room) => ({ value: room._id, label: `${room.name} · ${room.hotelId}` }));
      })]);
    }
    if (section === "employees") {
      lookups.push(["hotelId", "hotels", api.getAdminHotels().then((rows) => {
        return rows.map((hotel) => ({ value: hotel.slug || hotel._id, label: `${hotel.name} · ${hotel.city}` }));
      })]);
      lookups.push(["departmentId", "departments", api.getAdminDepartments().then((rows) => {
        if (active) setEmployeeDepartments(rows);
        return rows.map((department) => ({ value: department._id, label: department.name }));
      })]);
    }
    if (section === "housekeeping") {
      lookups.push(["hotelId", "hotels", api.getAdminHotels().then((rows) => {
        if (active) setHousekeepingHotels(rows);
        return rows.map((hotel) => ({ value: hotel.slug || hotel._id, label: `${hotel.name} · ${hotel.city || hotel.slug}` }));
      })]);
      lookups.push(["roomNumber", "rooms", api.getAdminRooms().then((rows) => {
        if (active) setHousekeepingRooms(rows);
        return rows.map((room) => ({ value: room.name, label: `${room.name} · ${room.hotelId}` }));
      })]);
      lookups.push(["assignedTo", "employees", api.getAdminEmployees().then((rows) =>
        rows.map((employee) => ({ value: employee.employeeCode || employee.id, label: `${employee.name} · ${employee.position}` })),
      )]);
      api.getAdminReservations().then((res) => {
        if (active && res?.bookings) setHousekeepingReservations(res.bookings);
      }).catch(() => { });
    }
    if (lookups.length === 0) return () => { active = false; };

    setLoadingLookups(true);
    Promise.all(lookups.map(async ([field, label, request]): Promise<
      | { field: string; label: string; options: { value: string; label: string }[] }
      | { field: string; label: string; error: string }
    > => {
      try {
        return { field, label, options: await request };
      } catch (error) {
        return { field, label, error: error instanceof Error ? error.message : "Request failed" };
      }
    })).then((results) => {
      if (!active) return;
      const options: Record<string, { value: string; label: string }[]> = {};
      const errors: string[] = [];
      for (const result of results) {
        if ("options" in result) options[result.field] = result.options;
        else errors.push(`${result.label}: ${result.error}`);
      }
      setLookupOptions(options);
      setLookupErrors(errors);
    }).finally(() => {
      if (active) setLoadingLookups(false);
    });
    return () => { active = false; };
  }, [section]);

  const reservationRoomOptions = useMemo(() => {
    if (section !== "reservations") return [];
    const selectedHotelId = values.hotelId;
    if (!selectedHotelId) return [];
    const selectedHotel = reservationHotels.find(
      (h) => (h.slug || h._id) === selectedHotelId || h._id === selectedHotelId || h.slug === selectedHotelId,
    );
    return reservationRooms
      .filter((room) => {
        if (selectedHotel) {
          return room.hotelId === selectedHotel.slug || room.hotelId === selectedHotel._id || room.hotelId === selectedHotelId;
        }
        return room.hotelId === selectedHotelId;
      })
      .map((room) => ({
        value: room._id,
        label: `${room.name} · ₹${room.price.toLocaleString("en-IN")}/night (${room.capacity} guests)`,
      }));
  }, [section, values.hotelId, reservationHotels, reservationRooms]);

  const employeeDepartmentOptions = useMemo(() => {
    if (section !== "employees") return [];
    return employeeDepartments
      .filter((dept) => dept.isActive !== false)
      .map((dept) => ({
        value: dept._id,
        label: dept.isActive === false ? `${dept.name} (Inactive)` : dept.name,
      }));
  }, [section, employeeDepartments]);

  const housekeepingRoomOptions = useMemo(() => {
    if (section !== "housekeeping") return [];
    const selectedHotelId = values.hotelId;
    if (!selectedHotelId) return [];
    const selectedHotel = housekeepingHotels.find(
      (h) => (h.slug || h._id) === selectedHotelId || h._id === selectedHotelId || h.slug === selectedHotelId,
    );
    return housekeepingRooms
      .filter((room) => {
        if (selectedHotel) {
          return room.hotelId === selectedHotel.slug || room.hotelId === selectedHotel._id || room.hotelId === selectedHotelId;
        }
        return room.hotelId === selectedHotelId;
      })
      .map((room) => ({
        value: room.name,
        label: `${room.name} (${room.capacity} guests)`,
      }));
  }, [section, values.hotelId, housekeepingHotels, housekeepingRooms]);

  const selectedHousekeepingHotel = useMemo(() => {
    if (section !== "housekeeping" || !values.hotelId) return null;
    return (
      housekeepingHotels.find(
        (h) => (h.slug || h._id) === values.hotelId || h._id === values.hotelId || h.slug === values.hotelId,
      ) || null
    );
  }, [section, values.hotelId, housekeepingHotels]);

  const selectedHousekeepingRoom = useMemo(() => {
    if (section !== "housekeeping" || !values.roomNumber) return null;
    return (
      housekeepingRooms.find(
        (r) =>
          r.name === values.roomNumber &&
          (selectedHousekeepingHotel
            ? r.hotelId === selectedHousekeepingHotel.slug ||
            r.hotelId === selectedHousekeepingHotel._id ||
            r.hotelId === values.hotelId
            : true),
      ) || null
    );
  }, [section, values.roomNumber, selectedHousekeepingHotel, housekeepingRooms, values.hotelId]);

  const matchedGuest = useMemo(() => {
    if (section !== "housekeeping" || !values.hotelId || !values.roomNumber || !values.taskDate) return null;
    const dateStr = values.taskDate.slice(0, 10);
    return (
      housekeepingReservations.find((b) => {
        if (b.status === "CANCELLED" || b.status === "EXPIRED") return false;
        const hotelMatch =
          b.hotel_id === values.hotelId ||
          (selectedHousekeepingHotel &&
            (b.hotel_id === selectedHousekeepingHotel.slug ||
              b.hotel_id === selectedHousekeepingHotel._id ||
              b.hotel_name.toLowerCase() === selectedHousekeepingHotel.name.toLowerCase()));
        if (!hotelMatch) return false;

        const roomMatch =
          (b.room_type_name && b.room_type_name.toLowerCase() === values.roomNumber.toLowerCase()) ||
          (selectedHousekeepingRoom && b.room_type_id === selectedHousekeepingRoom._id);
        if (!roomMatch) return false;

        const checkIn = b.check_in_date.slice(0, 10);
        const checkOut = b.check_out_date.slice(0, 10);
        return dateStr >= checkIn && dateStr <= checkOut;
      }) || null
    );
  }, [
    section,
    values.hotelId,
    values.roomNumber,
    values.taskDate,
    housekeepingReservations,
    selectedHousekeepingHotel,
    selectedHousekeepingRoom,
  ]);

  const requiredLookupsReady = fields
    .filter((field) => field.required && ["hotelId", "departmentId", "roomTypeId", "roomNumber"].includes(field.name))
    .every((field) => {
      if (field.name === "roomTypeId" && section === "reservations") {
        return Boolean(values.hotelId && reservationRoomOptions.length > 0);
      }
      if (field.name === "departmentId" && section === "employees") {
        return employeeDepartmentOptions.length > 0;
      }
      if (field.name === "roomNumber" && section === "housekeeping") {
        return Boolean(values.hotelId && housekeepingRoomOptions.length > 0);
      }
      return Boolean(lookupOptions[field.name]?.length);
    });
  const hasRequiredLookups = fields.some((field) => field.required && ["hotelId", "departmentId", "roomTypeId", "roomNumber"].includes(field.name));
  const missingRequiredOptions = fields.some((field) => {
    if (field.name === "roomTypeId" && section === "reservations") {
      return Boolean(values.hotelId && reservationRoomOptions.length === 0);
    }
    if (field.name === "departmentId" && section === "employees") {
      return employeeDepartmentOptions.length === 0;
    }
    if (field.name === "roomNumber" && section === "housekeeping") {
      return Boolean(values.hotelId && housekeepingRoomOptions.length === 0);
    }
    return field.required && ["hotelId", "departmentId", "roomNumber"].includes(field.name) && !lookupOptions[field.name]?.length;
  });

  return (
    <div className="admin-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="admin-dialog" onSubmit={(event) => {
        event.preventDefault();
        const data: Record<string, unknown> = Object.fromEntries(Object.entries(values).filter(([, value]) => includeEmptyValues || value !== ""));
        for (const field of ["basePrice", "price", "capacity", "totalInventory", "salary", "guestsCount", "roomCount", "discountValue"]) {
          if (data[field] !== undefined) data[field] = Number(data[field]);
        }
        for (const field of fields) {
          const value = data[field.name];
          if (field.type === "number" && value !== undefined) data[field.name] = Number(value);
          if (field.type === "list" && typeof value === "string") {
            data[field.name] = value.split(",").map((item) => item.trim()).filter(Boolean);
          }
          if (field.name === "isActive" && typeof data[field.name] === "string") {
            data[field.name] = data[field.name] === "true";
          }
        }
        if (section === "housekeeping") {
          if (matchedGuest) {
            data.guestName = `${matchedGuest.guest_first_name} ${matchedGuest.guest_last_name}`.trim();
            data.guestEmail = matchedGuest.guest_email || "";
            data.guestPhone = matchedGuest.guest_phone || "";
            data.bookingReference = matchedGuest.booking_code || "";
            data.checkInDate = matchedGuest.check_in_date;
            data.checkOutDate = matchedGuest.check_out_date;
          } else {
            data.guestName = "Vacant";
          }
        }
        onSubmit(data, files);
      }}>
        <div className="admin-dialog-heading"><div><span className="admin-eyebrow">{initialValues ? "EDIT RECORD" : "NEW RECORD"}</span><h2>{title || sectionTitles[section].action}</h2></div><button type="button" className="admin-row-menu" aria-label="Close dialog" onClick={onClose}>×</button></div>
        <div className="admin-dialog-fields">
          {fields.map((field) => {
            const isReservationRoom = field.name === "roomTypeId" && section === "reservations";
            const isEmployeeDept = field.name === "departmentId" && section === "employees";
            const isHousekeepingRoom = field.name === "roomNumber" && section === "housekeeping";
            const options = isReservationRoom
              ? reservationRoomOptions
              : isEmployeeDept
                ? employeeDepartmentOptions
                : isHousekeepingRoom
                  ? housekeepingRoomOptions
                  : lookupOptions[field.name];
            return (
              <label key={field.name}>{field.label}
                {field.type === "file" ? (
                  <>
                    {field.name === "imageFile" && currentImage ? (
                      <img className="admin-thumbnail" src={currentImage} alt="Current room" />
                    ) : null}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      multiple={field.multiple}
                      onChange={(event) => setFiles((current) => ({
                        ...current,
                        [field.name]: Array.from(event.target.files || []),
                      }))}
                    />
                    {files[field.name]?.length ? (
                      <small>{files[field.name].map((file) => file.name).join(", ")}</small>
                    ) : null}
                  </>
                ) : field.type === "textarea" ? (
                  <textarea
                    required={field.required}
                    placeholder={field.placeholder}
                    value={values[field.name] || ""}
                    onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                  />
                ) : options ? (
                  <select
                    required={field.required}
                    value={values[field.name] || ""}
                    disabled={(isReservationRoom || isHousekeepingRoom) && !values.hotelId}
                    onChange={(event) => {
                      const val = event.target.value;
                      setValues((current) => ({
                        ...current,
                        [field.name]: val,
                        ...(field.name === "hotelId" && section === "reservations" ? { roomTypeId: "" } : {}),
                        ...(field.name === "hotelId" && section === "housekeeping" ? { roomNumber: "" } : {}),
                      }));
                    }}
                  >
                    <option value="">
                      {loadingLookups
                        ? "Loading choices…"
                        : (isReservationRoom || isHousekeepingRoom) && !values.hotelId
                          ? "Select a hotel first"
                          : isReservationRoom && options.length === 0
                            ? "No rooms available for this hotel"
                            : isEmployeeDept && options.length === 0
                              ? "No departments available"
                              : isHousekeepingRoom && options.length === 0
                                ? "No rooms available for this hotel"
                                : "Select an option"}
                    </option>
                    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : field.options ? (
                  <select
                    required={field.required}
                    value={values[field.name] || ""}
                    onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                  >
                    <option value="">Select an option</option>
                    {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : (
                  <input
                    autoComplete="off"
                    required={field.required}
                    type={field.type === "list" ? "text" : field.type || "text"}
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    placeholder={field.placeholder}
                    pattern={field.pattern}
                    title={field.title}
                    value={values[field.name] || ""}
                    onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
                  />
                )}
              </label>
            );
          })}
        </div>
        {lookupErrors.length > 0 && <p className="admin-dialog-error" role="alert">Could not load record choices: {lookupErrors.join("; ")}. Start the related services and retry.</p>}
        {!loadingLookups && lookupErrors.length === 0 && hasRequiredLookups && missingRequiredOptions &&
          <p className="admin-dialog-error" role="alert">
            {section === "reservations" && values.hotelId && reservationRoomOptions.length === 0
              ? "No rooms exist for the selected hotel yet. Create rooms for this hotel first under the Rooms tab."
              : "No matching records exist yet. Create the required hotel or department first."}
          </p>}
        {section === "housekeeping" && (
          <label className="admin-dialog-select">Priority
            <select value={values.priority || "NORMAL"} onChange={(event) => setValues((current) => ({ ...current, priority: event.target.value }))}>
              <option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option>
            </select>
          </label>
        )}
        {section === "housekeeping" && values.hotelId && values.roomNumber && values.taskDate && (
          <div className={`admin-occupancy-card ${matchedGuest ? "is-occupied" : "is-vacant"}`}>
            <div className="admin-occupancy-card-header">
              <span className="admin-occupancy-title">Guest Occupancy ({values.taskDate})</span>
              {matchedGuest ? (
                <span
                  className={`admin-occupancy-badge ${values.taskDate.slice(0, 10) === matchedGuest.check_in_date.slice(0, 10)
                    ? "arriving"
                    : values.taskDate.slice(0, 10) === matchedGuest.check_out_date.slice(0, 10)
                      ? "departing"
                      : "occupied"
                    }`}
                >
                  {values.taskDate.slice(0, 10) === matchedGuest.check_in_date.slice(0, 10)
                    ? "Arriving today"
                    : values.taskDate.slice(0, 10) === matchedGuest.check_out_date.slice(0, 10)
                      ? "Departing today"
                      : "In-House (Stayover)"}
                </span>
              ) : (
                <span className="admin-occupancy-badge vacant">Vacant</span>
              )}
            </div>
            {matchedGuest ? (
              <div className="admin-occupancy-grid">
                <div className="admin-occupancy-item">
                  <span className="admin-occupancy-label">Guest</span>
                  <span className="admin-occupancy-val">{matchedGuest.guest_first_name} {matchedGuest.guest_last_name}</span>
                </div>
                <div className="admin-occupancy-item">
                  <span className="admin-occupancy-label">Booking Reference</span>
                  <span className="admin-occupancy-val">{matchedGuest.booking_code}</span>
                </div>
                <div className="admin-occupancy-item">
                  <span className="admin-occupancy-label">Contact</span>
                  <span className="admin-occupancy-val">{matchedGuest.guest_email || "—"}{matchedGuest.guest_phone ? ` · ${matchedGuest.guest_phone}` : ""}</span>
                </div>
                <div className="admin-occupancy-item">
                  <span className="admin-occupancy-label">Stay Window</span>
                  <span className="admin-occupancy-val">{matchedGuest.check_in_date} → {matchedGuest.check_out_date}</span>
                </div>
              </div>
            ) : (
              <p style={{ margin: "4px 0 0", color: "#617169", fontSize: "9px" }}>
                Room is vacant. No active guest reservation occupying this room on this date.
              </p>
            )}
          </div>
        )}
        <div className="admin-dialog-actions"><button type="button" className="admin-secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="admin-primary-button" disabled={loadingLookups || !requiredLookupsReady}>{submitLabel || "Save record"}</button></div>
      </form>
    </div>
  );
}

function Dashboard() {
  const [notice, setNotice] = useState("");
  const [overview, setOverview] = useState<{
    hotels: AdminHotel[] | null;
    rooms: AdminRoom[] | null;
    employees: AdminEmployee[] | null;
    tasks: HousekeepingTask[] | null;
    reservations: AdminBooking[] | null;
    payments: AdminPayment[] | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const refreshOverview = () => {
      void Promise.allSettled([
        api.getAdminHotels(), api.getAdminRooms(), api.getAdminEmployees(),
        api.getAdminHousekeepingTasks(), api.getAdminReservations(), api.getAdminPayments(),
      ]).then(([hotelResult, roomResult, employeeResult, taskResult, reservationResult, paymentResult]) => {
        if (!active) return;
        const failures = [hotelResult, roomResult, employeeResult, taskResult, reservationResult, paymentResult].filter((result) => result.status === "rejected");
        setOverview({
          hotels: hotelResult.status === "fulfilled" ? hotelResult.value : null,
          rooms: roomResult.status === "fulfilled" ? roomResult.value : null,
          employees: employeeResult.status === "fulfilled" ? employeeResult.value : null,
          tasks: taskResult.status === "fulfilled" ? taskResult.value : null,
          reservations: reservationResult.status === "fulfilled" ? reservationResult.value.bookings : null,
          payments: paymentResult.status === "fulfilled" ? paymentResult.value : null,
        });
        if (failures.length) setNotice(`${failures.length} dashboard service${failures.length === 1 ? "" : "s"} could not be reached.`);
      });
    };
    refreshOverview();
    const timer = window.setInterval(refreshOverview, 5000);
    window.addEventListener("focus", refreshOverview);
    window.addEventListener("stayease-reservations-updated", refreshOverview);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refreshOverview); window.removeEventListener("stayease-reservations-updated", refreshOverview); };
  }, []);

  const revenueData = useMemo(() => {
    const now = new Date();
    const days = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29 + index);
      return {
        key: reportDateKey(date),
        label: date.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
      };
    });
    const dayIndex = new Map(days.map((day, index) => [day.key, index]));
    const rows = days.map((day) => ({ ...day, bookings: 0, revenue: 0 }));
    for (const payment of overview?.payments || []) {
      const index = dayIndex.get(reportDateKey(payment.createdAt));
      if (index !== undefined) rows[index].revenue += netCollectedPayment(payment);
    }
    return rows;
  }, [overview?.payments]);
  const revenueTotal = revenueData.reduce((sum, month) => sum + month.revenue, 0);

  const dashboardCards = [
    { label: "Properties", value: overview?.hotels ? formatNumber(overview.hotels.length) : overview ? "Unavailable" : "Loading…", note: "Hotel database" },
    { label: "Room inventory", value: overview?.rooms ? formatNumber(overview.rooms.reduce((sum, room) => sum + room.totalInventory, 0)) : overview ? "Unavailable" : "Loading…", note: "Room database" },
    { label: "Reservations", value: overview?.reservations ? formatNumber(overview.reservations.length) : overview ? "Unavailable" : "Loading…", note: "Booking database" },
    { label: "Team members", value: overview?.employees ? formatNumber(overview.employees.length) : overview ? "Unavailable" : "Loading…", note: "Employee database" },
    { label: "Open housekeeping", value: overview?.tasks ? formatNumber(overview.tasks.filter((task) => task.status !== "INSPECTED").length) : overview ? "Unavailable" : "Loading…", note: "Housekeeping database" },
    { label: "Guest rating", value: overview?.hotels ? (overview.hotels.length ? `${(overview.hotels.reduce((sum, hotel) => sum + hotel.rating, 0) / overview.hotels.length).toFixed(1)} / 5` : "—") : overview ? "Unavailable" : "Loading…", note: "Average from stored properties" },
  ];
  const roomInventory = new Map<string, { types: number; rooms: number }>();
  for (const room of overview?.rooms || []) {
    const current = roomInventory.get(room.hotelId) || { types: 0, rooms: 0 };
    current.types += 1;
    current.rooms += room.totalInventory;
    roomInventory.set(room.hotelId, current);
  }
  const upcoming = overview?.reservations?.slice(0, 4) || [];
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

  function handleExportExcel() {
    const todayStr = new Date().toISOString().split("T")[0];
    const headers = ["Category", "Item / Property", "Details", "Metric / Status", "Notes"];
    const rows: (string | number)[][] = [
      ["METRICS", "Properties", "Hotel database", overview?.hotels?.length ?? 0, "Connected hotels"],
      ["METRICS", "Room Inventory", "Room database", overview?.rooms?.reduce((sum, room) => sum + room.totalInventory, 0) ?? 0, "Total rooms across all properties"],
      ["METRICS", "Reservations", "Booking database", overview?.reservations?.length ?? 0, "Total bookings"],
      ["METRICS", "Team Members", "Employee database", overview?.employees?.length ?? 0, "Total staff"],
      ["METRICS", "Open Housekeeping", "Housekeeping database", overview?.tasks?.filter((task) => task.status !== "INSPECTED").length ?? 0, "Pending tasks"],
      ["METRICS", "Guest Rating", "Average from properties", overview?.hotels?.length ? (overview.hotels.reduce((sum, hotel) => sum + hotel.rating, 0) / overview.hotels.length).toFixed(1) : "—", "Out of 5.0"],
      ["", "", "", "", ""],
      ["ROOM INVENTORY", "Property", "Room Types", "Total Rooms", "Status"],
    ];

    if (overview?.rooms && overview.hotels) {
      for (const [hotelId, inventory] of roomInventory.entries()) {
        const hotel = overview.hotels.find((item) => item.slug === hotelId || item._id === hotelId);
        rows.push([
          "ROOM INVENTORY",
          hotel?.name || hotelId,
          `${inventory.types} types`,
          inventory.rooms,
          "Active Property",
        ]);
      }
    }

    rows.push(["", "", "", "", ""]);
    rows.push(["RECENT RESERVATIONS", "Guest Name", "Hotel & Room", "Amount", "Status"]);

    if (overview?.reservations) {
      for (const b of overview.reservations.slice(0, 50)) {
        rows.push([
          "RECENT RESERVATIONS",
          `${b.guest_first_name} ${b.guest_last_name}`,
          `${b.hotel_name} · ${b.room_type_name}`,
          `₹${b.total_price.toLocaleString("en-IN")}`,
          b.status,
        ]);
      }
    }

    exportToExcel({
      filename: `dashboard_overview_${todayStr}`,
      sheetName: "Workspace Overview",
      headers,
      rows,
    });
    setNotice("Exported workspace overview to Excel.");
  }

  return (
    <>
      <div className="admin-page-heading">
        <div><div className="admin-eyebrow">{today}&nbsp; · &nbsp;DATABASE OVERVIEW</div><h1>Workspace overview</h1><p>Counts below come from connected service databases.</p></div>
        <div className="admin-heading-actions">
          <button
            type="button"
            className="admin-secondary-button"
            onClick={handleExportExcel}
            title="Export workspace summary to Excel (.xlsx)"
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <DownloadIcon size={13} /> <span>Export to Excel</span>
          </button>
          <button type="button" className="admin-secondary-button" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      {notice && <div className="admin-inline-notice" role="status">{notice}</div>}
      <Stats section="dashboard" cards={dashboardCards} />
      <div className="admin-dashboard-grid">
        <section className="admin-panel admin-chart-panel">
          <div className="admin-panel-heading"><div><h2>Revenue overview</h2><p>Daily net revenue · last 30 days</p></div></div>
          {overview?.payments
            ? <>
                <RevenueAreaChart data={revenueData} labelInterval={5} />
                <div className="admin-chart-total"><strong>{formatReportCurrency(revenueTotal)}</strong><span>Net collected in the last 30 days</span></div>
              </>
            : <div className="admin-empty">{overview ? "Payment data is unavailable." : "Loading payment data…"}</div>}
        </section>
        <section className="admin-panel admin-occupancy-panel">
          <div className="admin-panel-heading"><div><h2>Room inventory by property</h2><p>Counts from the room database</p></div></div>
          {overview?.rooms && overview.hotels ? Array.from(roomInventory, ([hotelId, inventory]) => {
            const hotel = overview.hotels?.find((item) => item.slug === hotelId || item._id === hotelId);
            return <div className="admin-occupancy-row" key={hotelId}><span>{hotel?.name || hotelId}</span><strong>{formatNumber(inventory.rooms)} rooms · {inventory.types} types</strong></div>;
          }) : <div className="admin-empty">{overview ? "Room inventory is unavailable." : "Loading room inventory…"}</div>}
        </section>
        <section className="admin-panel admin-dashboard-table">
          <div className="admin-panel-heading"><div><h2>Recent reservations</h2><p>Latest records from the booking database</p></div><Link href="/admin/reservations" className="admin-mini-link">View all →</Link></div>
          <div className="admin-compact-rows">{upcoming.map((booking) => <div className="admin-compact-row" key={booking.id}><span className="admin-row-avatar">{booking.guest_first_name.slice(0, 1)}{booking.guest_last_name.slice(0, 1)}</span><span className="admin-compact-person"><strong>{booking.guest_first_name} {booking.guest_last_name}</strong><small>{booking.hotel_name} · {booking.room_type_name}</small></span><StatusBadge status={booking.status.replaceAll("_", " ")} /><strong className="admin-compact-price">₹{booking.total_price.toLocaleString("en-IN")}</strong></div>)}
            {overview?.reservations?.length === 0 && <div className="admin-empty">No reservations are stored.</div>}
            {!overview?.reservations && <div className="admin-empty">{overview ? "Reservation data is unavailable." : "Loading reservations…"}</div>}
          </div>
        </section>
        <section className="admin-panel admin-activity-panel">
          <div className="admin-panel-heading"><div><h2>Recent activity</h2><p>Service event history</p></div><Link href="/admin/audit" className="admin-mini-link">Audit log →</Link></div>
          <div className="admin-empty">No audit-event feed is connected. No sample activity is displayed.</div>
        </section>
      </div>
      <div className="admin-dashboard-note"><span>ⓘ</span><span>Dashboard metrics are read from service databases. Failed services are marked unavailable rather than replaced with sample values.</span><Link href="/admin/reports">Reports →</Link></div>
    </>
  );
}

function Reports() {
  const [bookings, setBookings] = useState<AdminBooking[] | null>(null);
  const [payments, setPayments] = useState<AdminPayment[] | null>(null);
  const [restaurantOrders, setRestaurantOrders] = useState<RestaurantOrder[] | null>(null);
  const [restaurantPayments, setRestaurantPayments] = useState<RestaurantOrderPaymentRecord[] | null>(null);
  const [hotels, setHotels] = useState<AdminHotel[] | null>(null);
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [error, setError] = useState("");
  const [periodMonths, setPeriodMonths] = useState<6 | 12>(6);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.getAdminReservations(),
      api.getAdminHotelPayments(),
      api.getAdminRestaurantOrders(),
      api.getAdminRestaurantOrderPayments(),
      api.getAdminHotels(),
      api.getAdminRooms(),
    ]).then(([bookingResult, paymentResult, restaurantOrderResult, restaurantPaymentResult, hotelResult, roomResult]) => {
      if (!active) return;
      if (bookingResult.status === "fulfilled") setBookings(bookingResult.value.bookings);
      if (paymentResult.status === "fulfilled") setPayments(paymentResult.value);
      if (restaurantOrderResult.status === "fulfilled") setRestaurantOrders(restaurantOrderResult.value);
      if (restaurantPaymentResult.status === "fulfilled") setRestaurantPayments(restaurantPaymentResult.value);
      if (hotelResult.status === "fulfilled") setHotels(hotelResult.value);
      if (roomResult.status === "fulfilled") setRooms(roomResult.value);
      const failures = [bookingResult, paymentResult, restaurantOrderResult, restaurantPaymentResult, hotelResult, roomResult].filter((result) => result.status === "rejected").length;
      if (failures) setError(`${failures} data source${failures === 1 ? "" : "s"} could not be reached.`);
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const monthBuckets = useMemo(() => {
    const now = new Date();
    return Array.from({ length: periodMonths }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - periodMonths + index + 1, 1);
      return {
        key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
        label: date.toLocaleDateString("en-IN", periodMonths === 12 ? { month: "short", year: "2-digit" } : { month: "short" }),
      };
    });
  }, [periodMonths]);
  const monthKeys = useMemo(() => new Set(monthBuckets.map((month) => month.key)), [monthBuckets]);
  const periodBookings = useMemo(
    () => bookings?.filter((booking) => monthKeys.has(reportMonthKey(booking.created_at || booking.check_in_date))) ?? null,
    [bookings, monthKeys],
  );
  const periodPayments = useMemo(
    () => payments?.filter((payment) => monthKeys.has(reportMonthKey(payment.createdAt))) ?? null,
    [payments, monthKeys],
  );
  const periodRestaurantOrders = useMemo(
    () => restaurantOrders?.filter((order) => monthKeys.has(reportMonthKey(order.createdAt))) ?? null,
    [restaurantOrders, monthKeys],
  );
  const periodRestaurantPayments = useMemo(
    () => restaurantPayments?.filter((payment) => monthKeys.has(reportMonthKey(payment.paidAt || payment.createdAt))) ?? null,
    [restaurantPayments, monthKeys],
  );
  const monthlyData = useMemo(() => {
    const monthIndex = new Map(monthBuckets.map((month, index) => [month.key, index]));
    const rows = monthBuckets.map((month) => ({ ...month, bookings: 0, revenue: 0, foodRevenue: 0 }));
    for (const booking of periodBookings || []) {
      const index = monthIndex.get(reportMonthKey(booking.created_at || booking.check_in_date));
      if (index !== undefined) rows[index].bookings += 1;
    }
    for (const payment of periodPayments || []) {
      const index = monthIndex.get(reportMonthKey(payment.createdAt));
      if (index !== undefined) rows[index].revenue += netCollectedPayment(payment);
    }
    for (const payment of periodRestaurantPayments || []) {
      const index = monthIndex.get(reportMonthKey(payment.paidAt || payment.createdAt));
      if (index !== undefined && payment.status.toUpperCase() === "SUCCESS") rows[index].foodRevenue += Number(payment.amount) || 0;
    }
    return rows;
  }, [monthBuckets, periodBookings, periodPayments, periodRestaurantPayments]);

  const netRevenue = periodPayments?.reduce((sum, payment) => sum + netCollectedPayment(payment), 0);
  const averageBookingValue = periodBookings?.length
    ? periodBookings.reduce((sum, booking) => sum + booking.total_price, 0) / periodBookings.length
    : null;
  const reservationStatuses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const booking of periodBookings || []) {
      const status = booking.status.replaceAll("_", " ");
      counts.set(status, (counts.get(status) || 0) + 1);
    }
    return Array.from(counts, ([label, value], index) => ({
      label,
      value,
      color: reportStatusColor(label, index),
    }));
  }, [periodBookings]);
  const paymentStatuses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const payment of periodPayments || []) {
      const status = payment.status.replaceAll("_", " ");
      counts.set(status, (counts.get(status) || 0) + 1);
    }
    return Array.from(counts, ([label, value], index) => ({
      label,
      value,
      color: reportStatusColor(label, index),
    }));
  }, [periodPayments]);
  const propertyRevenue = useMemo(() => {
    const bookingByReference = new Map<string, AdminBooking>();
    for (const booking of periodBookings || []) {
      bookingByReference.set(booking.id.toLowerCase(), booking);
      bookingByReference.set(booking.booking_code.toLowerCase(), booking);
    }
    const totals = new Map<string, number>();
    for (const payment of periodPayments || []) {
      const booking = bookingByReference.get(payment.bookingId?.toLowerCase() || "")
        || bookingByReference.get(payment.bookingCode.toLowerCase());
      const propertyName = booking?.hotel_name || payment.metadata?.hotelName;
      const amount = netCollectedPayment(payment);
      if (!propertyName || amount <= 0) continue;
      totals.set(propertyName, (totals.get(propertyName) || 0) + amount);
    }
    return Array.from(totals, ([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [periodBookings, periodPayments]);
  const roomTypeDemand = useMemo(() => {
    const counts = new Map<string, number>();
    for (const booking of periodBookings || []) {
      counts.set(booking.room_type_name, (counts.get(booking.room_type_name) || 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [periodBookings]);
  const hotelRevenue = useMemo(() => {
    const names = new Map<string, string>();
    for (const booking of periodBookings || []) {
      names.set(booking.hotel_id, booking.hotel_name);
      names.set(booking.hotel_name, booking.hotel_name);
    }
    const bookingByReference = new Map<string, AdminBooking>();
    for (const booking of periodBookings || []) {
      bookingByReference.set(booking.id.toLowerCase(), booking);
      bookingByReference.set(booking.booking_code.toLowerCase(), booking);
    }
    const totals = new Map<string, { label: string; revenue: number; bookings: number }>();
    for (const booking of periodBookings || []) {
      const row = totals.get(booking.hotel_id) || { label: booking.hotel_name, revenue: 0, bookings: 0 };
      row.bookings += 1;
      totals.set(booking.hotel_id, row);
    }
    for (const payment of periodPayments || []) {
      const booking = bookingByReference.get(payment.bookingId?.toLowerCase() || "") || bookingByReference.get(payment.bookingCode.toLowerCase());
      const label = booking?.hotel_name || payment.metadata?.hotelName || names.get(payment.hotelId || "");
      if (!label) continue;
      const key = booking?.hotel_id || label;
      const row = totals.get(key) || { label, revenue: 0, bookings: 0 };
      row.revenue += netCollectedPayment(payment);
      totals.set(key, row);
    }
    return Array.from(totals.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 7);
  }, [periodBookings, periodPayments]);
  const hotelPaymentMethods = useMemo(() => paymentMethodSegments(periodPayments || []), [periodPayments]);
  const foodPaymentMethods = useMemo(() => paymentMethodSegments(periodRestaurantPayments || []), [periodRestaurantPayments]);
  const restaurantProducts = useMemo(() => {
    const products = new Map<string, { label: string; quantity: number; revenue: number }>();
    let ledgerItemCount = 0;
    for (const payment of periodRestaurantPayments || []) {
      if (payment.status.toUpperCase() !== "SUCCESS") continue;
      for (const item of payment.items || []) {
        ledgerItemCount += item.quantity;
        const row = products.get(item.name) || { label: item.name, quantity: 0, revenue: 0 };
        row.quantity += item.quantity;
        row.revenue += item.lineTotal;
        products.set(item.name, row);
      }
    }
    if (!ledgerItemCount) {
      for (const order of periodRestaurantOrders || []) {
        if (order.paymentStatus !== "PAID") continue;
        for (const item of order.items) {
          const row = products.get(item.name) || { label: item.name, quantity: 0, revenue: 0 };
          row.quantity += item.quantity;
          row.revenue += item.lineTotal;
          products.set(item.name, row);
        }
      }
    }
    return Array.from(products.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 7);
  }, [periodRestaurantPayments, periodRestaurantOrders]);
  const restaurantMix = useMemo(() => {
    const totals = new Map<string, { label: string; orders: number; revenue: number }>();
    for (const order of periodRestaurantOrders || []) {
      const row = totals.get(order.restaurantName) || { label: order.restaurantName, orders: 0, revenue: 0 };
      row.orders += 1;
      totals.set(order.restaurantName, row);
    }
    for (const payment of periodRestaurantPayments || []) {
      if (payment.status.toUpperCase() !== "SUCCESS") continue;
      const label = payment.restaurantName || "Restaurant";
      const row = totals.get(label) || { label, orders: 0, revenue: 0 };
      row.revenue += Number(payment.amount) || 0;
      totals.set(label, row);
    }
    return Array.from(totals.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 7);
  }, [periodRestaurantOrders, periodRestaurantPayments]);
  const roomInventory = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const room of rooms || []) grouped.set(room.name, (grouped.get(room.name) || 0) + room.totalInventory);
    return Array.from(grouped, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 7);
  }, [rooms]);
  const roomPricing = useMemo(() => {
    const grouped = new Map<string, { total: number; count: number }>();
    for (const room of rooms || []) {
      const row = grouped.get(room.name) || { total: 0, count: 0 };
      row.total += room.price;
      row.count += 1;
      grouped.set(room.name, row);
    }
    return Array.from(grouped, ([label, row]) => ({ label, value: row.total / row.count }))
      .sort((a, b) => b.value - a.value).slice(0, 7);
  }, [rooms]);
  const hotelRatings = useMemo(() => (hotels || []).map((hotel) => ({ label: hotel.name, value: hotel.rating }))
    .sort((a, b) => b.value - a.value).slice(0, 7), [hotels]);
  const hotelCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const hotel of hotels || []) {
      const category = hotel.category?.trim() || "Uncategorized";
      counts.set(category, (counts.get(category) || 0) + 1);
    }
    return Array.from(counts, ([label, value], index) => ({ label, value, color: reportStatusColor(label, index) }));
  }, [hotels]);
  const hotelCount = hotels?.length;
  const roomCount = rooms?.reduce((sum, room) => sum + room.totalInventory, 0);
  const currentUser = api.getUser();
  const isPortfolioAdmin = currentUser?.role === "ADMIN" || currentUser?.email?.toLowerCase() === "mala@gmail.com";

  function handleExportExcel() {
    const todayStr = new Date().toISOString().split("T")[0];
    const headers = ["Booking Code", "Guest Name", "Hotel", "Room Type", "Status", "Amount (INR)", "Check-in", "Check-out"];
    const rows: (string | number)[][] = (periodBookings || []).map((b) => [
      b.booking_code,
      `${b.guest_first_name} ${b.guest_last_name}`,
      b.hotel_name,
      b.room_type_name,
      b.status,
      b.total_price,
      b.check_in_date,
      b.check_out_date,
    ]);
    exportToExcel({
      filename: `reports_summary_${todayStr}`,
      sheetName: "Summary Report",
      headers,
      rows,
      sheets: [
        {
          sheetName: "Hotel Payments",
          headers: ["Payment ID", "Booking Code", "Status", "Method", "Provider", "Amount (INR)", "Created At"],
          rows: (periodPayments || []).map((payment) => [payment.id, payment.bookingCode, payment.status, payment.paymentMethod || "Unspecified", payment.provider, payment.amount, payment.createdAt]),
        },
        {
          sheetName: "Restaurant Orders",
          headers: ["Order Number", "Restaurant", "Status", "Payment Status", "Total (INR)", "Created At"],
          rows: (periodRestaurantOrders || []).map((order) => [order.orderNumber, order.restaurantName, order.status, order.paymentStatus, order.total, order.createdAt]),
        },
        {
          sheetName: "Food Payments",
          headers: ["Payment ID", "Booking Code", "Restaurant", "Status", "Method", "Amount (INR)", "Paid At"],
          rows: (periodRestaurantPayments || []).map((payment) => [payment.id, payment.bookingCode, payment.restaurantName || "", payment.status, payment.paymentMethod || payment.provider, payment.amount, payment.paidAt || payment.createdAt]),
        },
        {
          sheetName: "Menu Item Sales",
          headers: ["Menu Item", "Units Sold", "Sales (INR)"],
          rows: restaurantProducts.map((item) => [item.label, item.quantity, item.revenue]),
        },
        {
          sheetName: "Room Inventory",
          headers: ["Room Type", "Inventory"],
          rows: roomInventory.map((room) => [room.label, room.value]),
        },
        {
          sheetName: "Hotels",
          headers: ["Hotel", "City", "Category", "Rating", "Active"],
          rows: (hotels || []).map((hotel) => [hotel.name, hotel.city, hotel.category, hotel.rating, hotel.isActive]),
        },
      ],
    });
  }

  return <>
    <PageHeader section="reports" notice={error} onAction={() => window.print()} actionAvailable={false} onExportExcel={handleExportExcel} />
    <div className="reports-toolbar">
      <div>
        <strong>{isPortfolioAdmin ? "Portfolio analytics" : "Property analytics"}</strong>
        <span>{isPortfolioAdmin ? "All properties · live reservation and payment data" : "Scoped to the properties assigned to your account"}</span>
      </div>
      <label className="reports-period">Period
        <select value={periodMonths} onChange={(event) => setPeriodMonths(event.target.value === "12" ? 12 : 6)}>
          <option value={6}>Last 6 months</option>
          <option value={12}>Last 12 months</option>
        </select>
      </label>
    </div>

    <div className="reports-kpi-grid">
      <ReportMetric label="Reservations" value={periodBookings ? formatNumber(periodBookings.length) : loading ? "Loading…" : "Unavailable"} detail={`${periodMonths}-month period`} />
      <ReportMetric label="Net collected revenue" value={netRevenue === undefined ? loading ? "Loading…" : "Unavailable" : formatReportCurrency(netRevenue)} detail="Successful payments less refunds" />
      <ReportMetric label="Payment records" value={periodPayments ? formatNumber(periodPayments.length) : loading ? "Loading…" : "Unavailable"} detail={`${periodMonths}-month period`} />
      <ReportMetric label="Average booking value" value={averageBookingValue === null ? periodBookings ? "—" : loading ? "Loading…" : "Unavailable" : formatReportCurrency(averageBookingValue)} detail="Reservation value per booking" />
    </div>

    <div className="reports-kpi-grid reports-kpi-grid-secondary">
      <ReportMetric label="Restaurant orders" value={periodRestaurantOrders ? formatNumber(periodRestaurantOrders.length) : loading ? "Loading…" : "Unavailable"} detail="Food orders created in this period" />
      <ReportMetric label="Restaurant revenue" value={periodRestaurantPayments ? formatReportCurrency(periodRestaurantPayments.reduce((sum, payment) => sum + (payment.status.toUpperCase() === "SUCCESS" ? Number(payment.amount) || 0 : 0), 0)) : loading ? "Loading…" : "Unavailable"} detail="Successful restaurant payments" />
      <ReportMetric label="Hotels in scope" value={hotelCount === undefined ? loading ? "Loading…" : "Unavailable" : formatNumber(hotelCount)} detail="Available hotel records" />
      <ReportMetric label="Room inventory" value={roomCount === undefined ? loading ? "Loading…" : "Unavailable" : formatNumber(roomCount)} detail="Rooms across available room types" />
    </div>

    <div className="reports-chart-grid">
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Collected revenue trend</h2><p>Monthly net payments after successful refunds</p></div></div>
        {periodPayments === null
          ? <div className="admin-empty">{loading ? "Loading payment data…" : "Payment data is unavailable."}</div>
          : periodPayments.length
            ? <RevenueAreaChart data={monthlyData} />
            : <div className="admin-empty">No payments are recorded for this period.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Reservation status</h2><p>Bookings by current status</p></div></div>
        {periodBookings === null
          ? <div className="admin-empty">{loading ? "Loading reservation data…" : "Reservation data is unavailable."}</div>
          : <ReportDonut segments={reservationStatuses} centerLabel="Bookings" />}
      </section>
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Reservation activity</h2><p>Bookings created in each month</p></div></div>
        {periodBookings === null
          ? <div className="admin-empty">{loading ? "Loading reservation data…" : "Reservation data is unavailable."}</div>
          : periodBookings.length
            ? <MonthlyBookingBars data={monthlyData} />
            : <div className="admin-empty">No reservations are recorded for this period.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Payment status</h2><p>Transaction records by status</p></div></div>
        {periodPayments === null
          ? <div className="admin-empty">{loading ? "Loading payment data…" : "Payment data is unavailable."}</div>
          : <ReportDonut segments={paymentStatuses} centerLabel="Payments" />}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Collected by property</h2><p>Net payment totals for your available property data</p></div></div>
        {periodPayments === null
          ? <div className="admin-empty">{loading ? "Loading payment data…" : "Payment data is unavailable."}</div>
          : propertyRevenue.length
            ? <ReportHorizontalBars items={propertyRevenue} formatValue={formatReportCurrency} />
            : <div className="admin-empty">No property-level payment totals are available for this period.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Room type demand</h2><p>Reservations by room type</p></div></div>
        {periodBookings === null
          ? <div className="admin-empty">{loading ? "Loading reservation data…" : "Reservation data is unavailable."}</div>
          : roomTypeDemand.length
            ? <ReportHorizontalBars items={roomTypeDemand} formatValue={formatNumber} />
            : <div className="admin-empty">No room type demand is available for this period.</div>}
      </section>
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Hotel performance</h2><p>Net collected revenue and booking volume by property</p></div></div>
        {periodBookings === null || periodPayments === null
          ? <div className="admin-empty">{loading ? "Loading hotel performance…" : "Hotel performance data is unavailable."}</div>
          : hotelRevenue.length ? <ReportGroupedBars items={hotelRevenue.map((item) => ({ label: item.label, primary: item.revenue, secondary: item.bookings }))} primaryLabel="Revenue" secondaryLabel="Bookings" primaryFormat={formatReportCurrency} secondaryFormat={formatNumber} />
            : <div className="admin-empty">No hotel performance data is available for this period.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Hotel payment methods</h2><p>Successful and pending transactions by method</p></div></div>
        {periodPayments === null ? <div className="admin-empty">{loading ? "Loading hotel payments…" : "Hotel payment data is unavailable."}</div> : <ReportDonut segments={hotelPaymentMethods} centerLabel="Methods" />}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Room inventory mix</h2><p>Available inventory grouped by room type</p></div></div>
        {rooms === null ? <div className="admin-empty">{loading ? "Loading room inventory…" : "Room inventory is unavailable."}</div> : roomInventory.length ? <ReportHorizontalBars items={roomInventory} formatValue={formatNumber} /> : <div className="admin-empty">No room inventory is available.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Average room pricing</h2><p>Listed nightly price by room type</p></div></div>
        {rooms === null ? <div className="admin-empty">{loading ? "Loading room prices…" : "Room pricing is unavailable."}</div> : roomPricing.length ? <ReportHorizontalBars items={roomPricing} formatValue={formatReportCurrency} /> : <div className="admin-empty">No room pricing is available.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Hotel guest ratings</h2><p>Current average rating by property</p></div></div>
        {hotels === null ? <div className="admin-empty">{loading ? "Loading hotel ratings…" : "Hotel ratings are unavailable."}</div> : hotelRatings.length ? <ReportHorizontalBars items={hotelRatings} formatValue={(value) => `${value.toFixed(1)} / 5`} /> : <div className="admin-empty">No hotel ratings are available.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Hotel portfolio mix</h2><p>Hotels by category</p></div></div>
        {hotels === null ? <div className="admin-empty">{loading ? "Loading hotel categories…" : "Hotel category data is unavailable."}</div> : <ReportDonut segments={hotelCategories} centerLabel="Hotels" />}
      </section>
      <div className="reports-section-heading"><span>Restaurant analytics</span><p>Food orders, menu item sales, and restaurant payments</p></div>
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Restaurant performance</h2><p>Successful payment revenue compared with order volume</p></div></div>
        {periodRestaurantOrders === null || periodRestaurantPayments === null
          ? <div className="admin-empty">{loading ? "Loading restaurant performance…" : "Restaurant performance data is unavailable."}</div>
          : restaurantMix.length ? <ReportGroupedBars items={restaurantMix.map((item) => ({ label: item.label, primary: item.revenue, secondary: item.orders }))} primaryLabel="Revenue" secondaryLabel="Orders" primaryFormat={formatReportCurrency} secondaryFormat={formatNumber} />
            : <div className="admin-empty">No restaurant orders or payments are available for this period.</div>}
      </section>
      <section className="admin-panel reports-panel">
        <div className="admin-panel-heading"><div><h2>Restaurant payment methods</h2><p>Food order transactions by method</p></div></div>
        {periodRestaurantPayments === null ? <div className="admin-empty">{loading ? "Loading restaurant payments…" : "Restaurant payment data is unavailable."}</div> : <ReportDonut segments={foodPaymentMethods} centerLabel="Payments" />}
      </section>
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Best selling menu items</h2><p>Paid item quantities and sales value</p></div></div>
        {periodRestaurantPayments === null ? <div className="admin-empty">{loading ? "Loading menu sales…" : "Menu sales data is unavailable."}</div> : restaurantProducts.length ? <ReportGroupedBars items={restaurantProducts.map((item) => ({ label: item.label, primary: item.revenue, secondary: item.quantity }))} primaryLabel="Sales" secondaryLabel="Units" primaryFormat={formatReportCurrency} secondaryFormat={formatNumber} /> : <div className="admin-empty">No paid menu item sales are available for this period.</div>}
      </section>
      <section className="admin-panel reports-panel reports-panel-wide">
        <div className="admin-panel-heading"><div><h2>Hotel and restaurant revenue mix</h2><p>Monthly successful collection comparison across both businesses</p></div></div>
        {periodPayments === null || periodRestaurantPayments === null ? <div className="admin-empty">{loading ? "Loading revenue comparison…" : "Revenue comparison data is unavailable."}</div> : <ReportRevenueMixChart data={monthlyData} />}
      </section>
    </div>
    <p className="reports-footnote">Reports use live reservation, hotel payment, restaurant order, and restaurant payment records. Failed sources are marked unavailable; no sample values are added.</p>
  </>;
}

function reportMonthKey(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function reportDateKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function netCollectedPayment(payment: AdminPayment) {
  const status = payment.status.toUpperCase();
  if (status !== "SUCCESS" && status !== "REFUNDED") return 0;
  const amount = Number.isFinite(payment.amount) ? Math.max(0, payment.amount) : 0;
  const refundedAmount = (payment.refunds || [])
    .filter((refund) => refund.status.toUpperCase() === "SUCCESS")
    .reduce((sum, refund) => sum + refund.amount, 0);
  const effectiveRefund = status === "REFUNDED" && refundedAmount === 0 ? amount : refundedAmount;
  return Math.max(0, amount - effectiveRefund);
}

function formatReportCurrency(value: number) {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

function reportStatusColor(label: string, index: number) {
  const statusColors: Record<string, string> = {
    CONFIRMED: "#176b58",
    "PENDING PAYMENT": "#d2a451",
    "CHECKED IN": "#648da4",
    "CHECKED OUT": "#86a294",
    CANCELLED: "#bd7062",
    REFUNDED: "#927aa5",
    SUCCESS: "#176b58",
    FAILED: "#bd7062",
    PENDING: "#d2a451",
    EXPIRED: "#a7b3ad",
  };
  return statusColors[label.toUpperCase()] || ["#176b58", "#d2a451", "#648da4", "#927aa5", "#bd7062", "#86a294"][index % 6];
}

function ReportMetric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="admin-stat-card reports-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

type ReportMonthlyDatum = { key: string; label: string; bookings: number; revenue: number; foodRevenue: number };
type ReportSegment = { label: string; value: number; color: string };
type ReportBarItem = { label: string; value: number };

function paymentMethodSegments(payments: Array<AdminPayment | RestaurantOrderPaymentRecord>): ReportSegment[] {
  const counts = new Map<string, number>();
  for (const payment of payments) {
    const method = payment.paymentMethod?.trim() || payment.provider?.trim() || "Unspecified";
    counts.set(method, (counts.get(method) || 0) + 1);
  }
  return Array.from(counts, ([label, value], index) => ({ label, value, color: reportStatusColor(label, index) }));
}

function ReportGroupedBars({ items, primaryLabel, secondaryLabel, primaryFormat, secondaryFormat }: {
  items: Array<{ label: string; primary: number; secondary: number }>;
  primaryLabel: string;
  secondaryLabel: string;
  primaryFormat: (value: number) => string;
  secondaryFormat: (value: number) => string;
}) {
  const primaryMax = Math.max(...items.map((item) => item.primary), 1);
  const secondaryMax = Math.max(...items.map((item) => item.secondary), 1);
  return (
    <div className="reports-grouped-chart">
      <div className="reports-chart-legend"><span><i className="is-green" />{primaryLabel}</span><span><i className="is-blue" />{secondaryLabel}</span></div>
      {items.map((item) => <div className="reports-grouped-row" key={item.label}>
        <div className="reports-grouped-label" title={item.label}>{item.label}</div>
        <div className="reports-grouped-bars">
          <div className="reports-grouped-track" title={`${primaryLabel}: ${primaryFormat(item.primary)}`}><span className="is-green" style={{ width: `${item.primary / primaryMax * 100}%` }} /></div>
          <div className="reports-grouped-track" title={`${secondaryLabel}: ${secondaryFormat(item.secondary)}`}><span className="is-blue" style={{ width: `${item.secondary / secondaryMax * 100}%` }} /></div>
        </div>
        <div className="reports-grouped-values"><strong>{primaryFormat(item.primary)}</strong><strong>{secondaryFormat(item.secondary)}</strong></div>
      </div>)}
    </div>
  );
}

function ReportRevenueMixChart({ data }: { data: ReportMonthlyDatum[] }) {
  const width = 760;
  const height = 250;
  const left = 48;
  const right = 18;
  const top = 18;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maximum = Math.max(...data.flatMap((item) => [item.revenue, item.foodRevenue]), 1);
  const slot = plotWidth / Math.max(data.length, 1);
  const barWidth = Math.min(24, slot * .32);
  const points = data.map((item, index) => ({
    ...item,
    x: left + slot * index + slot / 2,
    y: top + plotHeight - (item.foodRevenue / maximum) * plotHeight,
  }));
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1]?.x || left} ${top + plotHeight} L ${points[0]?.x || left} ${top + plotHeight} Z`;
  return <div className="reports-area-chart reports-mix-chart">
    <div className="reports-chart-legend"><span><i className="is-green" />Hotel payments (bars)</span><span><i className="is-blue" />Restaurant payments (area)</span></div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly hotel and restaurant revenue comparison">
      {[0, .25, .5, .75, 1].map((ratio) => {
        const y = top + plotHeight - ratio * plotHeight;
        return <g key={ratio}><line x1={left} x2={width - right} y1={y} y2={y} stroke="#e9efec" strokeDasharray="3 4" /><text x={left - 7} y={y + 3} textAnchor="end" className="reports-axis-label">{formatCompactCurrency(maximum * ratio)}</text></g>;
      })}
      {data.map((item, index) => {
        const x = left + slot * index + slot / 2;
        const barHeight = item.revenue / maximum * plotHeight;
        return <rect key={item.key} x={x - barWidth / 2} y={top + plotHeight - barHeight} width={barWidth} height={barHeight} rx="3" fill="#17836a"><title>{item.label}: hotel {formatReportCurrency(item.revenue)}</title></rect>;
      })}
      <path d={areaPath} fill="#648da4" fillOpacity=".16" />
      <path d={linePath} fill="none" stroke="#648da4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((point, index) => <g key={point.key}><circle cx={point.x} cy={point.y} r="3.5" fill="#fff" stroke="#648da4" strokeWidth="2"><title>{point.label}: restaurant {formatReportCurrency(point.foodRevenue)}</title></circle><text x={point.x} y={height - 8} textAnchor="middle" className="reports-axis-label">{index % (data.length > 8 ? 2 : 1) === 0 ? point.label : ""}</text></g>)}
    </svg>
  </div>;
}

function RevenueAreaChart({ data, labelInterval = 1 }: { data: ReportMonthlyDatum[]; labelInterval?: number }) {
  const width = 720;
  const height = 250;
  const left = 54;
  const right = 18;
  const top = 14;
  const bottom = 34;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const maximum = Math.max(...data.map((item) => item.revenue), 1);
  const points = data.map((item, index) => ({
    ...item,
    x: left + (data.length < 2 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth),
    y: top + plotHeight - (item.revenue / maximum) * plotHeight,
  }));
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${top + plotHeight} L ${points[0].x} ${top + plotHeight} Z`;

  return (
    <div className="reports-area-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Net collected revenue trend">
        <defs>
          <linearGradient id="reports-revenue-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#176b58" stopOpacity=".24" />
            <stop offset="100%" stopColor="#176b58" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = top + plotHeight - ratio * plotHeight;
          return (
            <g key={ratio}>
              <line x1={left} x2={width - right} y1={y} y2={y} stroke="#e9efec" strokeDasharray="3 4" />
              <text x={left - 8} y={y + 3} textAnchor="end" className="reports-axis-label">
                {formatCompactCurrency(maximum * ratio)}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="url(#reports-revenue-fill)" />
        <path d={linePath} fill="none" stroke="#176b58" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => (
          <g key={point.key}>
            <circle cx={point.x} cy={point.y} r="4" fill="#fff" stroke="#176b58" strokeWidth="2" />
            <title>{point.label}: {formatReportCurrency(point.revenue)}</title>
            <text x={point.x} y={height - 8} textAnchor="middle" className="reports-axis-label">
              {index % labelInterval === 0 || index === points.length - 1 ? point.label : ""}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function formatCompactCurrency(value: number) {
  if (value >= 10000000) return `₹${(value / 10000000).toFixed(1)}Cr`;
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (value >= 1000) return `₹${(value / 1000).toFixed(0)}k`;
  return `₹${Math.round(value)}`;
}

function MonthlyBookingBars({ data }: { data: ReportMonthlyDatum[] }) {
  const maximum = Math.max(...data.map((item) => item.bookings), 1);
  return (
    <div className="reports-monthly-bars" role="img" aria-label="Monthly reservations">
      {data.map((item) => (
        <div className="reports-month-column" key={item.key} title={`${item.label}: ${formatNumber(item.bookings)} reservations`}>
          <span className="reports-month-value">{item.bookings || ""}</span>
          <div className="reports-month-track">
            <span style={{ height: `${item.bookings ? Math.max(4, (item.bookings / maximum) * 100) : 0}%` }} />
          </div>
          <span className="reports-month-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function ReportDonut({ segments, centerLabel }: { segments: ReportSegment[]; centerLabel: string }) {
  const visibleSegments = segments.filter((segment) => segment.value > 0);
  const total = visibleSegments.reduce((sum, segment) => sum + segment.value, 0);
  let cumulative = 0;
  const gradient = total
    ? visibleSegments.map((segment) => {
      const start = (cumulative / total) * 100;
      cumulative += segment.value;
      return `${segment.color} ${start}% ${(cumulative / total) * 100}%`;
    }).join(", ")
    : "#edf1ef 0% 100%";

  return (
    <div className="reports-donut-layout">
      <div className="reports-donut" role="img" aria-label={`${centerLabel}: ${formatNumber(total)}`}>
        <div className="reports-donut-hole">
          <strong>{formatNumber(total)}</strong>
          <span>{centerLabel}</span>
        </div>
        <span className="reports-donut-pie" style={{ background: `conic-gradient(${gradient})` }} />
      </div>
      {visibleSegments.length ? (
        <ul className="reports-legend">
          {visibleSegments.map((segment) => (
            <li key={segment.label}>
              <span><i style={{ backgroundColor: segment.color }} />{segment.label}</span>
              <strong>{formatNumber(segment.value)}</strong>
            </li>
          ))}
        </ul>
      ) : <p className="reports-chart-empty">No records in this period.</p>}
    </div>
  );
}

function ReportHorizontalBars({ items, formatValue }: { items: ReportBarItem[]; formatValue: (value: number) => string }) {
  const maximum = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="reports-horizontal-bars" role="img" aria-label="Ranked report values">
      {items.map((item, index) => (
        <div className="reports-horizontal-row" key={item.label} title={`${item.label}: ${formatValue(item.value)}`}>
          <div className="reports-horizontal-heading"><span>{item.label}</span><strong>{formatValue(item.value)}</strong></div>
          <div className="reports-horizontal-track">
            <span className={index === 0 ? "is-primary" : ""} style={{ width: `${(item.value / maximum) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone = /active|confirmed|paid|available|published|completed|checked in|clean|inspected/i.test(status) ? "green" : /pending|scheduled|reply|occupied|unread|in progress/i.test(status) ? "amber" : /cancel|refund|maintenance|flagged|leave|expired|dirty/i.test(status) ? "rose" : "gray";
  return <span className={`admin-status status-${tone}`}><i />{status}</span>;
}

function ToggleRow(_props: { title: string; detail: string }) {
  return null;
}

