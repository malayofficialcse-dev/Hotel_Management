import { Hotel } from "./data";
import { canPerform } from "./rbac";
import { getSupabaseBrowserClient } from "./supabase";

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1").replace(/\/$/, "");
const isLocalDevelopment = process.env.NODE_ENV === "development";
const BOOKING_API_BASE_URL = (
  process.env.NEXT_PUBLIC_BOOKING_API_URL ||
  (isLocalDevelopment ? "http://localhost:8010/api/v1" : API_BASE_URL)
).replace(/\/$/, "");
const PAYMENT_API_BASE_URL = (
  process.env.NEXT_PUBLIC_PAYMENT_API_URL ||
  (isLocalDevelopment ? "http://localhost:8006/api/v1" : API_BASE_URL)
).replace(/\/$/, "");

export interface HoldRoomPayload {
  hotelId: string; hotelName: string; roomTypeId: string; roomTypeName: string;
  checkInDate: string; checkOutDate: string; guestsCount: number; roomCount: number;
  guestFirstName: string; guestLastName: string;
  guestEmail: string; guestPhone: string; specialRequests?: string;
}
export interface HoldRoomResponse { bookingId: string; bookingCode: string; expiresAt: string; holdSeconds: number; totalPrice: number; roomPricePerNight: number; cancellationPolicy: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE"; paymentPolicy: "PAY_NOW" | "PAY_AT_PROPERTY"; cancellationDeadline: string | null; }

export interface AdminHotel {
  _id: string;
  slug: string;
  name: string;
  city: string;
  location: string;
  latitude?: number;
  longitude?: number;
  mainImage?: string;
  galleryImages?: string[];
  basePrice: number;
  rating: number;
  reviewsCount: number;
  tag?: string;
  offer?: string;
  category: string;
  amenities?: string[];
  description?: string;
  isActive: boolean;
}

export interface AdminRoom {
  _id: string;
  hotelId: string;
  name: string;
  price: number;
  capacity: number;
  totalInventory: number;
  description?: string;
  amenities?: string[];
  bedType?: string;
  roomSize?: string;
  image?: string;
  isActive: boolean;
  cancellationPolicy?: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  paymentPolicy?: "PAY_NOW" | "PAY_AT_PROPERTY";
}

export interface AdminRoomAvailability {
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  totalInventory: number;
  currentlyBooked: number;
  availableInventory: number;
  isAvailable: boolean;
  pricePerNight: number;
}

export interface AdminRoomOccupancyDay {
  roomTypeId: string;
  date: string;
  bookedInventory: number;
}

export interface RoomAvailabilityCalendar {
  roomTypeId: string;
  startDate: string;
  endDate: string;
  totalInventory: number;
  days: Array<{
    date: string;
    bookedInventory: number;
    availableInventory: number;
    isAvailable: boolean;
    status: "AVAILABLE" | "PARTIALLY_BOOKED" | "LIMITED" | "FULL";
  }>;
}

export interface AdminDepartment {
  _id: string;
  name: string;
  description?: string;
  isActive: boolean;
}

export interface AdminEmployee {
  id: string;
  employeeCode?: string;
  userId?: string;
  hotelId?: string;
  departmentId: string;
  name: string;
  email: string;
  phone?: string;
  position: string;
  joiningDate?: string;
  salary?: number | null;
  role?: string;
  permissions?: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean }> | null;
  isActive: boolean;
  department?: { id?: string; _id?: string; name: string; hotelId?: string } | null;
}

export interface AdminPayrollRecord {
  id: string;
  payrollRunId?: string | null;
  employeeId: string;
  hotelId?: string | null;
  payrollMonth: string;
  baseSalary: number;
  allowances: number;
  deductions: number;
  netSalary: number;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";
  workingDays: number;
  paidDays: number;
  unpaidDays: number;
  earningsBreakdown?: { name: string; amount: number; taxable: boolean }[] | null;
  deductionsBreakdown?: { name: string; amount: number; taxable: boolean }[] | null;
  employerContributionsBreakdown?: { name: string; amount: number; taxable: boolean }[] | null;
  paidAt?: string | null;
  notes?: string | null;
  employee?: AdminEmployee | null;
}

export type EmployeePayslip = Omit<AdminPayrollRecord, "employee"> & {
  employee?: Pick<AdminEmployee, "name" | "employeeCode" | "email"> | null;
};

export type PayrollRunStatus = "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";
export interface AdminPayrollRun {
  id: string;
  scopeKey: string;
  hotelId?: string | null;
  payrollMonth: string;
  status: PayrollRunStatus;
  employeeCount: number;
  grossTotal: number;
  deductionsTotal: number;
  netTotal: number;
  employerCostTotal: number;
  createdBy?: string | null;
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  paidBy?: string | null;
  paidAt?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
  records: AdminPayrollRecord[];
  events: { id: string; actorId?: string | null; fromStatus?: string | null; toStatus: string; note?: string | null; createdAt: string }[];
}

export interface AdminPayrollComponent {
  id: string;
  employeeId: string;
  name: string;
  kind: "EARNING" | "DEDUCTION";
  calculation: "FIXED" | "PERCENTAGE";
  amount: number;
  isTaxable: boolean;
  isRecurring: boolean;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isActive: boolean;
  employee?: AdminEmployee;
}

export interface PayrollTaxSlab {
  minSalary: number;
  maxSalary: number | null;
  amount: number;
  februaryAmount?: number | null;
}

export interface PayrollStatutorySettings {
  hotelId?: string | null;
  jurisdiction?: string | null;
  pfEnabled: boolean;
  pfEmployeeRate: number;
  pfEmployerRate: number;
  pfWageCeiling: number;
  pfApplyAboveCeiling: boolean;
  esiEnabled: boolean;
  esiEmployeeRate: number;
  esiEmployerRate: number;
  esiWageCeiling: number;
  esiLowWageDailyExemption: number;
  professionalTaxEnabled: boolean;
  professionalTaxSlabs?: PayrollTaxSlab[] | null;
  medicalInsuranceEnabled: boolean;
  medicalInsuranceEmployerRate: number;
}

export interface PayrollStatutoryProfile {
  id?: string;
  employeeId: string;
  pfEnrolled: boolean;
  pfWageOverride?: number | null;
  providentFundNumber?: string | null;
  esiInsured: boolean;
  esiCoverageContinues: boolean;
  esiWageOverride?: number | null;
  esiInsuranceNumber?: string | null;
  esiEmployeeExempt: boolean;
  medicalInsuranceAmount: number;
  employee?: AdminEmployee;
}

export interface HrHoliday {
  id: string;
  hotelId?: string | null;
  name: string;
  date: string;
  type: string;
  description?: string | null;
  isActive: boolean;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  hotelId?: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  employee?: AdminEmployee | null;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  hotelId?: string | null;
  date: string;
  status: "PRESENT" | "ABSENT" | "LATE" | "REMOTE" | "ON_LEAVE";
  checkInAt?: string | null;
  checkOutAt?: string | null;
  notes?: string | null;
  employee?: AdminEmployee | null;
}

export type EmployeeLetterType = "OFFER" | "APPOINTMENT" | "RELIEVING" | "EXPERIENCE" | "PROMOTION" | "OTHER";

export interface EmployeeLetter {
  id: string;
  employeeId: string;
  type: EmployeeLetterType;
  title: string;
  issueDate: string;
  content: string;
  isPublished: boolean;
  createdAt: string;
  employee?: AdminEmployee | null;
}

export interface HousekeepingTask {
  _id: string;
  hotelId: string;
  departmentId?: string;
  departmentName?: string;
  roomNumber: string;
  taskDate?: string;
  scheduledDate?: string;
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
  bookingReference?: string;
  checkInDate?: string;
  checkOutDate?: string;
  status: string;
  assignedTo?: string;
  taskType?: string;
  priority?: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface AdminBooking {
  id: string;
  booking_code: string;
  hotel_id: string;
  hotel_name: string;
  room_type_id: string;
  room_type_name: string;
  check_in_date: string;
  check_out_date: string;
  total_nights?: number;
  guests_count?: number;
  room_count?: number;
  room_price_per_night?: number;
  taxes_and_fees?: number;
  total_price: number;
  cancellation_policy?: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  payment_policy?: "PAY_NOW" | "PAY_AT_PROPERTY";
  cancellation_deadline?: string | null;
  status: string;
  guest_first_name: string;
  guest_last_name: string;
  guest_email: string;
  guest_phone?: string;
  created_at: string;
}

export interface UserBooking {
  id: string;
  booking_code: string;
  hotel_id: string;
  hotel_name: string;
  room_type_id: string;
  room_type_name: string;
  check_in_date: string;
  check_out_date: string;
  total_nights: number;
  guests_count: number;
  room_count: number;
  room_price_per_night?: number;
  taxes_and_fees?: number;
  total_price: number;
  cancellation_policy?: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  payment_policy?: "PAY_NOW" | "PAY_AT_PROPERTY";
  cancellation_deadline?: string | null;
  status: string;
  guest_first_name?: string;
  guest_last_name?: string;
  guest_email?: string;
  guest_phone?: string;
  special_requests?: string;
  created_at: string;
}

export interface GuestServiceRequest {
  id: string;
  bookingId: string;
  requestType: string;
  details: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  hotelId?: string;
  hotelName?: string;
  bookingCode?: string;
  guestName?: string;
  guestEmail?: string;
  checkIn?: string;
  checkOut?: string;
}

export interface UserNotification {
  id: string;
  bookingId?: string;
  eventType: string;
  title: string;
  message: string;
  createdAt: string;
  readAt?: string | null;
}

export interface AdminOffer {
  _id: string;
  hotelId?: string;
  hotelIds?: string[];
  code: string;
  name: string;
  description?: string;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: number;
  startsAt?: string;
  endsAt?: string;
  isActive: boolean;
}

export interface PublicRoom {
  id: string;
  name: string;
  beds: string;
  detail: string;
  inclusions: string;
  price: number;
  image: string;
  capacity: number;
  totalInventory: number;
  cancellationPolicy: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  paymentPolicy: "PAY_NOW" | "PAY_AT_PROPERTY";
}

export interface PublicReview {
  _id: string;
  hotelId: string;
  userName: string;
  userAvatar?: string;
  rating: number;
  title?: string;
  comment: string;
  ratingsBreakdown?: { cleanliness?: number; comfort?: number; location?: number; service?: number; valueForMoney?: number };
  stayDate?: string;
  verifiedBooking?: boolean;
  helpfulCount?: number;
  createdAt?: string;
  isApproved?: boolean;
  isHidden?: boolean;
}

export interface RestaurantMenuItem {
  _id?: string;
  name: string;
  description?: string;
  category: string;
  price: number;
  image?: string;
  dietaryTags?: string[];
  isAvailable: boolean;
}

export interface Restaurant {
  _id: string;
  hotelId: string;
  name: string;
  description?: string;
  cuisine: string[];
  address?: string;
  phone?: string;
  openingHours?: string;
  priceRange?: string;
  image?: string;
  isActive: boolean;
  menuItems: RestaurantMenuItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface RestaurantReview {
  _id: string;
  restaurantId: string;
  hotelId: string;
  userId: string;
  userName: string;
  avatarUrl?: string;
  isDemo?: boolean;
  rating: number;
  title?: string;
  comment?: string;
  isApproved: boolean;
  isHidden: boolean;
  createdAt: string;
}

export interface RestaurantOrder {
  _id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  hotelId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: Array<{ menuItemId: string; name: string; price: number; quantity: number; lineTotal: number }>;
  fulfillment: "DINE_IN" | "TAKEAWAY";
  note?: string;
  staffNote?: string;
  total: number;
  paymentMethod: "PAY_AT_RESTAURANT";
  paymentStatus: "DUE" | "PAID";
  status: "NEW" | "ACCEPTED" | "PREPARING" | "READY" | "COMPLETED" | "REJECTED" | "CANCELLED";
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantTableReservation {
  _id: string;
  restaurantId: string;
  restaurantName: string;
  hotelId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  date: string;
  time: string;
  partySize: number;
  note?: string;
  staffNote?: string;
  status: "PENDING" | "CONFIRMED" | "DECLINED" | "CANCELLED";
  createdAt: string;
  updatedAt: string;
}

export interface DiningTable {
  id: string;
  hotel_id: string;
  restaurant_id: string;
  table_number: string;
  capacity: number;
  shape: "ROUND" | "SQUARE";
  layout_x: number;
  layout_y: number;
  active: boolean;
  available?: boolean;
}

export type DiningFloorSetting = "INDOOR" | "ROOFTOP" | "TERRACE" | "GARDEN" | "OUTDOOR" | "BASEMENT";

export type DiningFloorFeatureType =
  | "ENTRANCE"
  | "FRONT_DESK"
  | "RESTROOM"
  | "KITCHEN"
  | "WINDOW"
  | "WAYPOINT"
  | "EXIT"
  | "STAIRS"
  | "ELEVATOR"
  | "BAR";

export interface DiningFloorFeature {
  id: string;
  type: DiningFloorFeatureType;
  label: string;
  x: number;
  y: number;
}

export interface DiningFloorPlan {
  restaurant_id: string;
  hotel_id: string;
  floor_label: string;
  setting: DiningFloorSetting;
  view_label: string;
  width_m: number;
  length_m: number;
  walkway_start_x: number;
  walkway_start_y: number;
  walkway_end_x: number;
  walkway_end_y: number;
  features: DiningFloorFeature[];
  updated_at?: string | null;
}

export interface DiningReservation {
  id: string;
  reservation_code: string;
  restaurant_id: string;
  restaurant_name: string;
  hotel_id: string;
  table_id: string;
  user_id?: string | null;
  room_booking_id?: string | null;
  guest_type: "INTERNAL" | "EXTERNAL";
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  party_size: number;
  starts_at: string;
  ends_at: string;
  status: "CONFIRMED" | "CHECKED_IN" | "CANCELLED" | "COMPLETED";
  checked_in_at?: string | null;
  checked_out_at?: string | null;
  table_number: string;
  capacity: number;
  shape: "ROUND" | "SQUARE";
  layout_x: number;
  layout_y: number;
  note?: string;
}

export interface DiningOrder {
  id: string;
  order_code: string;
  reservation_id: string;
  restaurant_id: string;
  hotel_id: string;
  user_id?: string | null;
  items: Array<{ menuItemId: string; name: string; quantity: number; unitPrice: number; lineTotal: number }>;
  total: number | string;
  status: "PENDING_PAYMENT" | "NEW" | "ACCEPTED" | "PREPARING" | "READY" | "SERVED" | "COMPLETED" | "REJECTED" | "CANCELLED";
  paid_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminDiningOrder extends DiningOrder {
  guest_name: string;
  guest_phone: string;
  reservation_code: string;
  reservation_starts_at: string;
  reservation_ends_at: string;
  guest_type: DiningReservation["guest_type"];
  party_size: number;
  table_number: string;
}

export interface HotelReviewStats {
  totalReviews: number;
  averageRating: number;
  ratingDistribution: Record<number, number>;
}

export interface UserSession {
  id: string;
  email: string;
  name: string;
  role: string;
  avatarUrl?: string;
  authProvider?: string;
  emailVerified?: boolean;
  hasPassword?: boolean;
  hotelId?: string;
  departmentId?: string;
  department?: { id?: string; _id?: string; name?: string; hotelId?: string } | null;
  phone?: string;
  employeeCode?: string;
  permissions?: any;
}

function getToken() { return typeof window === "undefined" ? undefined : window.localStorage.getItem("stayease-token") || undefined; }

let sessionValidation: Promise<boolean | null> | null = null;
let sessionRefresh: Promise<string | null> | null = null;

function refreshAccessToken(): Promise<string | null> {
  if (!sessionRefresh) {
    sessionRefresh = (async () => {
      const refreshToken = window.localStorage.getItem("stayease-refresh-token");
      if (!refreshToken) return null;

      try {
        const { data, error } = await getSupabaseBrowserClient().auth.refreshSession({ refresh_token: refreshToken });
        if (error || !data.session) return null;
        window.localStorage.setItem("stayease-token", data.session.access_token);
        window.localStorage.setItem("stayease-refresh-token", data.session.refresh_token);
        return data.session.access_token;
      } catch {
        return null;
      }
    })().finally(() => {
      sessionRefresh = null;
    });
  }

  return sessionRefresh;
}

function validateCurrentSession(token: string): Promise<boolean | null> {
  if (!sessionValidation) {
    sessionValidation = fetch(`${API_BASE_URL}/auth/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const result = await response.json().catch(() => null) as { valid?: boolean } | null;
        return typeof result?.valid === "boolean" ? result.valid : null;
      })
      .catch(() => null)
      .finally(() => {
        sessionValidation = null;
      });
  }

  return sessionValidation;
}

function getUser(): UserSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("stayease-user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function publishReservationChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("stayease-reservations-updated"));
  try { window.localStorage.setItem("stayease-reservations-updated-at", String(Date.now())); } catch { /* The focused tab still refreshes from the custom event. */ }
}

function getAdminDataScope() {
  const user = getUser();
  if (!user || user.role === "ADMIN" || user.email?.toLowerCase() === "mala@gmail.com") return null;
  return {
    hotelId: user.hotelId || user.department?.hotelId,
    departmentId: user.departmentId || user.department?.id || user.department?._id,
  };
}

function scopeByHotel<T>(rows: T[], getHotelId: (row: T) => string | undefined): T[] {
  const scope = getAdminDataScope();
  if (!scope) return rows;
  if (!scope.hotelId) return [];
  return rows.filter((row) => getHotelId(row) === scope.hotelId);
}

function scopeByDepartmentOrHotel<T>(
  rows: T[],
  getDepartmentId: (row: T) => string | undefined,
  getHotelId: (row: T) => string | undefined,
): T[] {
  const scope = getAdminDataScope();
  if (!scope) return rows;
  if (String(getUser()?.role || "").toUpperCase() === "HOTEL_HEAD") {
    if (!scope.hotelId) return [];
    return rows.filter((row) => getHotelId(row) === scope.hotelId);
  }
  if (scope.departmentId) return rows.filter((row) => getDepartmentId(row) === scope.departmentId);
  if (!scope.hotelId) return [];
  return rows.filter((row) => getHotelId(row) === scope.hotelId);
}

function scopeAdminEmployees(rows: AdminEmployee[]) {
  const scope = getAdminDataScope();
  if (!scope) return rows;
  if (!scope.hotelId) return [];

  const hotelEmployees = rows.filter(
    (employee) => (employee.hotelId || employee.department?.hotelId) === scope.hotelId,
  );
  const user = getUser();
  const role = String(user?.role || "").toUpperCase();
  const canViewHotelEmployees =
    ["HOTEL_ADMIN", "HOTEL_MANAGER", "HOTEL_HEAD", "MANAGER"].includes(role) ||
    canPerform(user, "employees", "view");

  if (canViewHotelEmployees || !scope.departmentId) return hotelEmployees;
  return hotelEmployees.filter((employee) => employee.departmentId === scope.departmentId);
}

function toPublicHotel(hotel: AdminHotel): Hotel {
  const categories: Hotel["category"][] = [
    "Boutique hotels",
    "Beach resorts",
    "Heritage stays",
    "City hotels",
    "Villas & retreats",
  ];
  return {
    id: hotel.slug || hotel._id,
    name: hotel.name,
    city: hotel.city,
    location: hotel.location,
    latitude: hotel.latitude,
    longitude: hotel.longitude,
    image: hotel.mainImage || "",
    galleryImages: hotel.galleryImages || [],
    price: hotel.basePrice,
    rating: String(hotel.rating),
    reviews: hotel.reviewsCount,
    description: hotel.description || "",
    tag: hotel.tag || "",
    features: hotel.amenities || [],
    offer: hotel.offer || "",
    category: categories.includes(hotel.category as Hotel["category"])
      ? (hotel.category as Hotel["category"])
      : "Boutique hotels",
  };
}

async function request<T>(path: string, init: RequestInit = {}, baseUrl = API_BASE_URL): Promise<T> {
  const headers = new Headers(init.headers); headers.set("Accept", "application/json");
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  if (init.body && !isFormData && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const accessToken = getToken(); if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  const fetchWithTimeout = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);
    try {
      return await fetch(`${baseUrl}${path}`, { ...init, headers, cache: "no-store", signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error("The service took too long to respond. Please check that the booking services are running and try again.");
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  };
  let response = await fetchWithTimeout();
  const authPathsWithoutRefresh = ["/auth/login", "/auth/refresh", "/auth/validate"];
  if (response.status === 401 && accessToken && !authPathsWithoutRefresh.includes(path)) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      headers.set("Authorization", `Bearer ${refreshedToken}`);
      response = await fetchWithTimeout();
    }
  }

  const body = (await response.json().catch(() => ({}))) as { data?: T; message?: string } & T;
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined" && accessToken && !authPathsWithoutRefresh.includes(path)) {
      const sessionIsValid = await validateCurrentSession(getToken() || accessToken);
      if (sessionIsValid === false) {
        window.localStorage.removeItem("stayease-token");
        window.localStorage.removeItem("stayease-refresh-token");
        window.localStorage.removeItem("stayease-user");
        if (window.location.pathname.startsWith("/admin") && !window.location.pathname.startsWith("/admin/login")) {
          window.location.href = "/admin/login?reason=expired";
        }
      }
    }
    throw new Error(body.message || `Request failed (${response.status})`);
  }
  return (body.data === undefined ? body : body.data) as T;
}

function bookingRequest<T>(path: string, init: RequestInit = {}) {
  return request<T>(path, init, BOOKING_API_BASE_URL);
}

function paymentRequest<T>(path: string, init: RequestInit = {}) {
  return request<T>(path, init, PAYMENT_API_BASE_URL);
}

function persistAuthSession(result: {
  user?: UserSession;
  token?: string;
  tokens?: { accessToken: string; refreshToken: string };
}) {
  const token = result.tokens?.accessToken || result.token;
  if (typeof window !== "undefined") {
    if (token) window.localStorage.setItem("stayease-token", token);
    if (result.tokens?.refreshToken) window.localStorage.setItem("stayease-refresh-token", result.tokens.refreshToken);
    if (result.user) window.localStorage.setItem("stayease-user", JSON.stringify(result.user));
    window.dispatchEvent(new Event("stayease-user-updated"));
  }
  return token;
}

export const api = {
  getToken() { return getToken(); },
  getUser() { return getUser(); },
  async refreshSession() { return Boolean(await refreshAccessToken()); },
  async register(data: { email: string; password: string; name: string; phone?: string }) {
    const { data: result, error } = await getSupabaseBrowserClient().auth.signUp({ email: data.email.trim().toLowerCase(), password: data.password, options: { emailRedirectTo: `${window.location.origin}/auth/callback`, data: { full_name: data.name.trim(), phone: data.phone || "" } } });
    if (error || !result.user) throw new Error(error?.message || "Unable to create your account");
    if (result.user.identities?.length === 0) throw new Error("An account with this email already exists. Sign in or reset your password.");
    if (!result.session) return { confirmationRequired: true, message: "We sent you an email confirmation link. Click the link to confirm your account and finish signing in." };
    const synced = await api.syncSupabaseSession(result.session.access_token, result.session.refresh_token);
    return { ...synced, confirmationRequired: false };
  },
  async login(data: { email: string; password: string }) {
    const { data: result, error } = await getSupabaseBrowserClient().auth.signInWithPassword({ email: data.email.trim().toLowerCase(), password: data.password });
    if (error || !result.session) throw new Error(error?.message || "Unable to sign in");
    const synced = await api.syncSupabaseSession(result.session.access_token, result.session.refresh_token);
    return { ...synced, token: result.session.access_token };
  },
  async adminLogin(data: { email: string; password: string }) {
    // Staff and administrator credentials are managed by the auth service's
    // employee directory/PostgreSQL, not by Supabase customer auth.
    const result = await request<{
      success: boolean;
      user: UserSession;
      token?: string;
      tokens?: { accessToken: string; refreshToken: string };
    }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: data.email.trim(), password: data.password }),
    });
    persistAuthSession(result);
    return result;
  },
  async getGoogleAuthUrl(returnUrl?: string) {
    return this.getOAuthUrl("google", returnUrl);
  },
  async getOAuthUrl(provider: string, returnUrl?: string) {
    const { data, error } = await getSupabaseBrowserClient().auth.signInWithOAuth({ provider: provider as any, options: { redirectTo: `${window.location.origin}/auth/callback${returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : ""}` } });
    if (error || !data.url) throw new Error(error?.message || "Unable to initialize OAuth sign-in");
    return { success: true, provider, url: data.url };
  },
  async sendEmailOtp(email: string) {
    const { error } = await getSupabaseBrowserClient().auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false } });
    if (error) throw new Error(error.message);
    return { success: true, message: "If this account can sign in with email, a one-time code has been sent." };
  },
  async verifyEmailOtp(email: string, token: string) {
    const { data, error } = await getSupabaseBrowserClient().auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "email" });
    if (error || !data.session) throw new Error(error?.message || "Unable to verify email code");
    return api.syncSupabaseSession(data.session.access_token, data.session.refresh_token);
  },
  async requestPasswordReset(email: string) {
    const { error } = await getSupabaseBrowserClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/auth/reset-password` });
    if (error) throw new Error(error.message);
    return { success: true, message: "If an account exists, a recovery link has been sent." };
  },
  async updatePassword(password: string) {
    const { error } = await getSupabaseBrowserClient().auth.updateUser({ password });
    if (error) throw new Error(error.message);
    return { success: true };
  },
  async exchangeSupabaseCode(code: string) {
    const result = await request<{ user: UserSession; tokens: { accessToken: string; refreshToken: string } }>("/auth/supabase/exchange-code", { method: "POST", body: JSON.stringify({ code }) });
    persistAuthSession(result);
    return result;
  },
  async syncSupabaseSession(accessToken: string, refreshToken?: string) {
    const result = await request<{ user: UserSession; mfaRequired?: boolean; tokens?: { accessToken: string; refreshToken: string } }>("/auth/supabase/session", { method: "POST", body: JSON.stringify({ accessToken, refreshToken }) });
    persistAuthSession(result);
    return result;
  },
  async getMfaFactors() { const { data, error } = await getSupabaseBrowserClient().auth.mfa.listFactors(); if (error) throw new Error(error.message); return data; },
  async enrollMfa() { const { data, error } = await getSupabaseBrowserClient().auth.mfa.enroll({ factorType: "totp" }); if (error) throw new Error(error.message); return data; },
  async challengeMfa(factorId: string) { const { data, error } = await getSupabaseBrowserClient().auth.mfa.challenge({ factorId }); if (error) throw new Error(error.message); return data; },
  async verifyMfa(factorId: string, challengeId: string, code: string) {
    const { data, error } = await getSupabaseBrowserClient().auth.mfa.verify({ factorId, challengeId, code });
    if (error || !data.access_token) throw new Error(error?.message || "Unable to verify MFA code");
    await api.syncSupabaseSession(data.access_token, data.refresh_token);
    return data;
  },
  async removeMfa(factorId: string) { const { error } = await getSupabaseBrowserClient().auth.mfa.unenroll({ factorId }); if (error) throw new Error(error.message); return { success: true }; },
  async completeGoogleAuth(code: string, state: string) {
    const result = await request<{
      success: boolean;
      isNewUser: boolean;
      returnUrl?: string;
      user: UserSession;
      tokens: { accessToken: string; refreshToken: string };
    }>("/auth/google/callback", {
      method: "POST",
      body: JSON.stringify({ code, state }),
    });
    const token = persistAuthSession(result);
    return { ...result, token };
  },
  async loginWithGoogleToken(idToken: string, returnUrl?: string) {
    const result = await request<{
      success: boolean;
      isNewUser: boolean;
      returnUrl?: string;
      user: UserSession;
      tokens: { accessToken: string; refreshToken: string };
    }>("/auth/google/token", {
      method: "POST",
      body: JSON.stringify({ idToken, returnUrl }),
    });
    const token = persistAuthSession(result);
    return { ...result, token };
  },
  logout() {
    if (typeof window !== "undefined") {
      try { void getSupabaseBrowserClient().auth.signOut({ scope: "global" }); } catch { /* local credentials are cleared below */ }
      window.localStorage.removeItem("stayease-token");
      window.localStorage.removeItem("stayease-refresh-token");
      window.localStorage.removeItem("stayease-user");
      window.dispatchEvent(new Event("stayease-user-updated"));
    }
  },
  async getProfile(): Promise<UserSession & { phone?: string; createdAt?: string }> {
    const res = await request<{ success: boolean; user: UserSession & { phone?: string; createdAt?: string } }>("/auth/me");
    if (res.user && typeof window !== "undefined") {
      window.localStorage.setItem("stayease-user", JSON.stringify(res.user));
      window.dispatchEvent(new Event("stayease-user-updated"));
    }
    return res.user;
  },
  async updateProfile(data: { name?: string; phone?: string; currentPassword?: string; newPassword?: string }): Promise<UserSession & { phone?: string; createdAt?: string }> {
    if (data.newPassword) {
      const { error } = await getSupabaseBrowserClient().auth.updateUser({ password: data.newPassword });
      if (error) throw new Error(error.message);
    }
    const res = await request<{ success: boolean; message: string; user: UserSession & { phone?: string; createdAt?: string } }>("/auth/me", {
      method: "PATCH",
      body: JSON.stringify({ name: data.name, phone: data.phone }),
    });
    if (res.user && typeof window !== "undefined") {
      window.localStorage.setItem("stayease-user", JSON.stringify(res.user));
      window.dispatchEvent(new Event("stayease-user-updated"));
    }
    return res.user;
  },
  async deleteAccount(): Promise<{ success: boolean; message: string }> {
    return request<{ success: boolean; message: string }>("/auth/me", { method: "DELETE" });
  },
  async getHotels(filters?: { city?: string; category?: string; search?: string; minPrice?: number; maxPrice?: number }): Promise<Hotel[]> { const params = new URLSearchParams(); Object.entries(filters || {}).forEach(([key, value]) => { if (value && value !== "All" && value !== "All Stays") params.set(key, String(value)); }); return (await request<AdminHotel[]>(`/hotels?${params}`)).map(toPublicHotel); },
  async getHotel(identifier: string): Promise<Hotel> { return toPublicHotel(await request<AdminHotel>(`/hotels/${encodeURIComponent(identifier)}`)); },
  async getAdminHotels() {
    const rows = await request<AdminHotel[]>("/hotels?includeInactive=true");
    return scopeByHotel(rows, (hotel) => hotel.slug || hotel._id);
  },
  uploadHotelImage(file: File) {
    const form = new FormData();
    form.append("image", file);
    return request<{ url: string; publicId: string }>("/hotels/images", { method: "POST", body: form });
  },
  createHotel(data: Record<string, unknown>) { return request<AdminHotel>("/hotels", { method: "POST", body: JSON.stringify(data) }); },
  updateHotel(id: string, data: Record<string, unknown>) { return request<AdminHotel>(`/hotels/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); },
  deleteHotel(id: string) { return request<void>(`/hotels/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async getAdminRooms() {
    const rows = await request<AdminRoom[]>("/rooms?includeInactive=true");
    return scopeByHotel(rows, (room) => room.hotelId);
  },
  getRoomsForHotel(hotelId: string) {
    return request<AdminRoom[]>(`/rooms/hotel/${encodeURIComponent(hotelId)}`);
  },
  getRoomAvailability(id: string, checkIn: string, checkOut: string, count: number) {
    const params = new URLSearchParams({ checkIn, checkOut, count: String(count) });
    return request<AdminRoomAvailability>(`/rooms/${encodeURIComponent(id)}/availability?${params}`);
  },
  getRoomAvailabilityCalendar(roomTypeId: string, startDate: string, endDate: string) {
    const params = new URLSearchParams({ roomTypeId, startDate, endDate });
    return bookingRequest<RoomAvailabilityCalendar>(`/bookings/availability?${params}`);
  },
  getAdminRoomOccupancyCalendar(roomTypeIds: string[], startDate: string, endDate: string) {
    const params = new URLSearchParams({
      roomTypeIds: roomTypeIds.join(","),
      startDate,
      endDate,
    });
    return bookingRequest<AdminRoomOccupancyDay[]>(`/bookings/admin/room-occupancy?${params}`);
  },
  uploadRoomImage(file: File) {
    const form = new FormData();
    form.append("image", file);
    return request<{ url: string; publicId: string }>("/rooms/images", { method: "POST", body: form });
  },
  createRoom(data: Record<string, unknown>) { return request<AdminRoom>("/rooms", { method: "POST", body: JSON.stringify(data) }); },
  updateRoom(id: string, data: Record<string, unknown>) { return request<AdminRoom>(`/rooms/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); },
  deleteRoom(id: string) { return request<void>(`/rooms/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async getAdminDepartments() {
    return request<AdminDepartment[]>("/departments");
  },
  createDepartment(data: Record<string, unknown>) { return request<AdminDepartment>("/departments", { method: "POST", body: JSON.stringify(data) }); },
  deleteDepartment(id: string) { return request<void>(`/departments/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async getAdminEmployees() {
    const rows = await request<AdminEmployee[]>("/employees");
    return scopeAdminEmployees(rows);
  },
  createEmployee(data: Record<string, unknown>) { return request<AdminEmployee>("/employees", { method: "POST", body: JSON.stringify(data) }); },
  updateEmployee(id: string, data: Record<string, unknown>) { return request<AdminEmployee>(`/employees/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); },
  deleteEmployee(id: string) { return request<void>(`/employees/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  getHrPayroll(month?: string) {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    return request<AdminPayrollRecord[]>(`/hr/payroll${params.size ? `?${params}` : ""}`);
  },
  getHrPayrollRuns(month?: string, hotelId?: string) {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (hotelId) params.set("hotelId", hotelId);
    return request<AdminPayrollRun[]>(`/hr/payroll/runs${params.size ? `?${params}` : ""}`);
  },
  generateHrPayrollRun(month: string, hotelId?: string) {
    return request<AdminPayrollRun | AdminPayrollRun[]>("/hr/payroll/runs/generate", {
      method: "POST",
      body: JSON.stringify({ month, ...(hotelId ? { hotelId } : {}) }),
    });
  },
  transitionHrPayrollRun(id: string, status: PayrollRunStatus, options?: { paymentReference?: string; note?: string }) {
    return request<AdminPayrollRun>(`/hr/payroll/runs/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, ...options }),
    });
  },
  getHrPayrollComponents(employeeId?: string) {
    const query = employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : "";
    return request<AdminPayrollComponent[]>(`/hr/payroll/components${query}`);
  },
  getPayrollStatutorySettings(hotelId?: string) {
    return request<PayrollStatutorySettings>(`/hr/payroll/settings${hotelId ? `?hotelId=${encodeURIComponent(hotelId)}` : ""}`);
  },
  savePayrollStatutorySettings(data: PayrollStatutorySettings, hotelId?: string) {
    return request<PayrollStatutorySettings>(`/hr/payroll/settings${hotelId ? `?hotelId=${encodeURIComponent(hotelId)}` : ""}`, { method: "PUT", body: JSON.stringify(data) });
  },
  getPayrollStatutoryProfiles(hotelId?: string) {
    return request<(PayrollStatutoryProfile & { employee: AdminEmployee })[]>(`/hr/payroll/profiles${hotelId ? `?hotelId=${encodeURIComponent(hotelId)}` : ""}`);
  },
  savePayrollStatutoryProfile(employeeId: string, data: Omit<PayrollStatutoryProfile, "id" | "employeeId">) {
    return request<PayrollStatutoryProfile>(`/hr/payroll/profiles/${encodeURIComponent(employeeId)}`, { method: "PUT", body: JSON.stringify(data) });
  },
  createHrPayrollComponent(data: { employeeId: string; name: string; kind: AdminPayrollComponent["kind"]; calculation: AdminPayrollComponent["calculation"]; amount: number; isTaxable: boolean; isRecurring: boolean; effectiveFrom: string; effectiveTo?: string }) {
    return request<AdminPayrollComponent>("/hr/payroll/components", { method: "POST", body: JSON.stringify(data) });
  },
  deleteHrPayrollComponent(id: string) {
    return request<AdminPayrollComponent>(`/hr/payroll/components/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  getHrHolidays() { return request<HrHoliday[]>('/hr/holidays'); },
  createHrHoliday(data: { name: string; date: string; type: string; description?: string; hotelId?: string }) {
    return request<HrHoliday>('/hr/holidays', { method: "POST", body: JSON.stringify(data) });
  },
  updateHrHoliday(id: string, data: Partial<Pick<HrHoliday, "name" | "date" | "type" | "description">>) {
    return request<HrHoliday>(`/hr/holidays/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  deleteHrHoliday(id: string) { return request<void>(`/hr/holidays/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  getHrLeaveRequests(status?: string) {
    return request<LeaveRequest[]>(`/hr/leave${status ? `?status=${encodeURIComponent(status)}` : ""}`);
  },
  createHrLeaveRequest(data: { employeeId: string; leaveType: string; startDate: string; endDate: string; reason?: string }) {
    return request<LeaveRequest>('/hr/leave', { method: "POST", body: JSON.stringify(data) });
  },
  updateHrLeaveRequest(id: string, status: LeaveRequest["status"]) {
    return request<LeaveRequest>(`/hr/leave/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
  },
  getHrAttendance(date: string) {
    return request<AttendanceRecord[]>(`/hr/attendance?date=${encodeURIComponent(date)}`);
  },
  saveHrAttendance(data: { employeeId: string; date: string; status: AttendanceRecord["status"]; checkInAt?: string; checkOutAt?: string; notes?: string }) {
    return request<AttendanceRecord>('/hr/attendance', { method: "POST", body: JSON.stringify(data) });
  },
  getHrEmployeeLetters(employeeId?: string) {
    const query = employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : "";
    return request<EmployeeLetter[]>(`/hr/letters${query}`);
  },
  createHrEmployeeLetter(data: { employeeId: string; type: EmployeeLetterType; title: string; issueDate: string; content: string; isPublished: boolean }) {
    return request<EmployeeLetter>("/hr/letters", { method: "POST", body: JSON.stringify(data) });
  },
  setHrEmployeeLetterPublished(id: string, isPublished: boolean) {
    return request<EmployeeLetter>(`/hr/letters/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ isPublished }) });
  },
  getMyAttendance(month: string) {
    return request<AttendanceRecord[]>(`/hr/self/attendance?month=${encodeURIComponent(month)}`);
  },
  markMyAttendance(action: "CHECK_IN" | "CHECK_OUT") {
    return request<AttendanceRecord>("/hr/self/attendance", { method: "POST", body: JSON.stringify({ action }) });
  },
  getMyLeaveRequests() {
    return request<LeaveRequest[]>("/hr/self/leave");
  },
  createMyLeaveRequest(data: { leaveType: string; startDate: string; endDate: string; reason?: string }) {
    return request<LeaveRequest>("/hr/self/leave", { method: "POST", body: JSON.stringify(data) });
  },
  getMyLetters() {
    return request<EmployeeLetter[]>("/hr/self/letters");
  },
  getMyPayslips() {
    return request<EmployeePayslip[]>("/hr/self/payslips");
  },
  async getAdminHousekeepingTasks() {
    const rows = await request<HousekeepingTask[]>("/housekeeping");
    return scopeByDepartmentOrHotel(rows, (task) => task.departmentId, (task) => task.hotelId);
  },
  createHousekeepingTask(data: Record<string, unknown>) { return request<HousekeepingTask>("/housekeeping", { method: "POST", body: JSON.stringify(data) }); },
  updateHousekeepingTask(id: string, data: Record<string, unknown>) { return request<HousekeepingTask>(`/housekeeping/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); },
  deleteHousekeepingTask(id: string) { return request<void>(`/housekeeping/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async getAdminReservations(params?: { page?: number; limit?: number }) {
    const qs = params && (params.page || params.limit)
      ? `?${new URLSearchParams({
        ...(params.page ? { page: String(params.page) } : {}),
        ...(params.limit ? { limit: String(params.limit) } : {}),
      }).toString()}`
      : "";
    const result = await bookingRequest<{
      bookings: AdminBooking[];
      total: number;
      page?: number;
      limit?: number;
      total_pages?: number;
    }>(`/bookings/admin${qs}`);
    const bookings = scopeByHotel(result.bookings, (booking) => booking.hotel_id);
    return { ...result, bookings, total: result.total || bookings.length };
  },
  async getAdminOffers() {
    const rows = await request<AdminOffer[]>("/offers?includeInactive=true");
    const scope = getAdminDataScope();
    if (!scope) return rows;
    if (!scope.hotelId) return [];
    const hotelId = scope.hotelId;
    return rows.filter((offer) =>
      offer.hotelId === hotelId || !offer.hotelIds?.length || offer.hotelIds.includes(hotelId),
    );
  },
  async getAdminPayments() {
    const [hotelPayments, restaurantPayments] = await Promise.all([
      paymentRequest<AdminPayment[]>("/payments/admin"),
      paymentRequest<AdminPayment[]>("/payments/restaurant-orders/admin"),
    ]);
    const rows = [...hotelPayments, ...restaurantPayments];
    const scope = getAdminDataScope();
    if (!scope) return rows;

    const bookings = await api.getAdminReservations();
    const scopedBookingIds = new Set(
      bookings.bookings
        .flatMap((booking) => [booking.id, booking.booking_code])
        .map((reference) => reference.trim().toLowerCase()),
    );
    return rows.filter((payment) => {
      const paymentHotelId = payment.hotelId || (
        typeof payment.metadata?.hotelId === "string" ? payment.metadata.hotelId : undefined
      );
      return (
        (Boolean(scope.hotelId) && paymentHotelId === scope.hotelId) ||
        scopedBookingIds.has((payment.bookingId || "").trim().toLowerCase()) ||
        scopedBookingIds.has(payment.bookingCode.trim().toLowerCase())
      );
    });
  },
  async getAdminHotelPayments() {
    const rows = await paymentRequest<AdminPayment[]>("/payments/admin");
    const scope = getAdminDataScope();
    if (!scope) return rows;
    if (!scope.hotelId) return [];
    const bookings = await api.getAdminReservations();
    const scopedBookingIds = new Set(bookings.bookings.flatMap((booking) => [booking.id, booking.booking_code]).map((reference) => reference.trim().toLowerCase()));
    return rows.filter((payment) => {
      const paymentHotelId = payment.hotelId || (typeof payment.metadata?.hotelId === "string" ? payment.metadata.hotelId : undefined);
      return paymentHotelId === scope.hotelId || scopedBookingIds.has((payment.bookingId || "").trim().toLowerCase()) || scopedBookingIds.has(payment.bookingCode.trim().toLowerCase());
    });
  },
  async getAdminRestaurantOrderPayments() {
    const rows = await paymentRequest<RestaurantOrderPaymentRecord[]>("/payments/restaurant-orders/admin/ledger");
    return scopeByHotel(rows, (payment) => payment.hotelId);
  },
  async getAdminReviews() {
    const rows = await request<AdminReview[]>("/reviews/admin");
    return scopeByHotel(rows, (review) => review.hotelId);
  },
  updateAdminReview(id: string, data: { isApproved?: boolean; isHidden?: boolean }) {
    return request<AdminReview>(`/reviews/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  deleteAdminReview(id: string) {
    return request<{ success: boolean }>(`/reviews/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async getRestaurantsForHotel(hotelId: string) {
    return request<Restaurant[]>(`/restaurants/hotel/${encodeURIComponent(hotelId)}`);
  },
  async getAllRestaurants() {
    return request<Restaurant[]>("/restaurants/public");
  },
  getRestaurantById(restaurantId: string) {
    return request<Restaurant>(`/restaurants/${encodeURIComponent(restaurantId)}`);
  },
  async getRestaurantReviews(restaurantId: string) {
    return request<RestaurantReview[]>(`/restaurants/${encodeURIComponent(restaurantId)}/reviews`);
  },
  getRestaurantReviewStats(restaurantId: string) {
    return request<HotelReviewStats>(`/restaurants/${encodeURIComponent(restaurantId)}/reviews/stats`);
  },
  createRestaurantOrder(restaurantId: string, data: {
    items: Array<{ menuItemId: string; quantity: number }>;
    fulfillment: "DINE_IN" | "TAKEAWAY";
    phone: string;
    note?: string;
  }) {
    return request<RestaurantOrder>(`/restaurants/${encodeURIComponent(restaurantId)}/orders`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  getMyRestaurantOrders() {
    return request<RestaurantOrder[]>("/restaurants/orders/mine");
  },
  cancelMyRestaurantOrder(id: string) {
    return request<RestaurantOrder>(`/restaurants/orders/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  updateMyRestaurantOrder(id: string, data: {
    items?: Array<{ menuItemId: string; quantity: number }>;
    fulfillment?: "DINE_IN" | "TAKEAWAY";
    phone?: string;
    note?: string;
  }) {
    return request<RestaurantOrder>(`/restaurants/orders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  async getAdminRestaurantOrders() {
    const rows = await request<RestaurantOrder[]>("/restaurants/admin/orders");
    return scopeByHotel(rows, (order) => order.hotelId);
  },
  updateRestaurantOrderStatus(id: string, status: RestaurantOrder["status"], staffNote?: string) {
    return request<RestaurantOrder>(`/restaurants/admin/orders/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, staffNote }),
    });
  },
  markRestaurantOrderPaid(id: string) {
    return request<RestaurantOrder>(`/restaurants/admin/orders/${encodeURIComponent(id)}/payment`, {
      method: "PATCH",
      body: JSON.stringify({}),
    });
  },
  createRestaurantTableReservation(restaurantId: string, data: {
    date: string;
    time: string;
    partySize: number;
    phone: string;
    note?: string;
  }) {
    return request<RestaurantTableReservation>(`/restaurants/${encodeURIComponent(restaurantId)}/reservations`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  getMyRestaurantTableReservations() {
    return request<RestaurantTableReservation[]>("/restaurants/reservations/mine");
  },
  cancelMyRestaurantTableReservation(id: string) {
    return request<RestaurantTableReservation>(`/restaurants/reservations/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  getAdminRestaurantTableReservations() {
    return request<RestaurantTableReservation[]>("/restaurants/admin/reservations");
  },
  updateRestaurantTableReservationStatus(
    id: string,
    status: RestaurantTableReservation["status"],
    staffNote?: string,
  ) {
    return request<RestaurantTableReservation>(`/restaurants/admin/reservations/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, staffNote }),
    });
  },
  createRestaurantReview(restaurantId: string, data: { rating: number; title?: string; comment?: string }) {
    return request<RestaurantReview>(`/restaurants/${encodeURIComponent(restaurantId)}/reviews`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  async getAdminRestaurants() {
    const rows = await request<Restaurant[]>("/restaurants/admin");
    return scopeByHotel(rows, (restaurant) => restaurant.hotelId);
  },
  async getAdminRestaurantReviews() {
    const rows = await request<RestaurantReview[]>("/restaurants/admin/reviews");
    return scopeByHotel(rows, (review) => review.hotelId);
  },
  createRestaurant(data: Partial<Restaurant> & { hotelId: string; name: string }) {
    return request<Restaurant>("/restaurants", { method: "POST", body: JSON.stringify(data) });
  },
  uploadRestaurantImage(file: File) {
    const form = new FormData();
    form.append("image", file);
    return request<{ url: string; publicId: string }>("/restaurants/images", { method: "POST", body: form });
  },
  updateRestaurant(id: string, data: Partial<Restaurant>) {
    return request<Restaurant>(`/restaurants/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  deleteRestaurant(id: string) {
    return request<{ success: boolean }>(`/restaurants/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  moderateRestaurantReview(restaurantId: string, reviewId: string, data: { isApproved?: boolean; isHidden?: boolean }) {
    return request<RestaurantReview>(
      `/restaurants/${encodeURIComponent(restaurantId)}/reviews/${encodeURIComponent(reviewId)}`,
      { method: "PATCH", body: JSON.stringify(data) },
    );
  },
  deleteRestaurantReview(restaurantId: string, reviewId: string) {
    return request<{ success: boolean }>(
      `/restaurants/${encodeURIComponent(restaurantId)}/reviews/${encodeURIComponent(reviewId)}`,
      { method: "DELETE" },
    );
  },
  createOffer(data: Record<string, unknown>) { return request<AdminOffer>("/offers", { method: "POST", body: JSON.stringify(data) }); },
  deleteOffer(id: string) { return request<void>(`/offers/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async getRoomsByHotel(hotelId: string): Promise<PublicRoom[]> {
    const rows = await request<(AdminRoom & { description?: string; amenities?: string[]; roomSize?: string; image?: string })[]>(
      `/rooms/hotel/${encodeURIComponent(hotelId)}`,
    );
    return rows.map((room) => ({
      id: room._id,
      name: room.name,
      beds: `${room.bedType || "Room"} · ${room.capacity} guests${room.roomSize ? ` · ${room.roomSize}` : ""}`,
      detail: room.description || "",
      inclusions: room.amenities?.join(" · ") || "",
      price: room.price,
      image: room.image || "",
      capacity: room.capacity,
      totalInventory: room.totalInventory,
      cancellationPolicy: room.cancellationPolicy || "FREE_24_HOURS",
      paymentPolicy: room.paymentPolicy || "PAY_NOW",
    }));
  },
  checkRoomAvailability(roomId: string, checkIn: string, checkOut: string, count = 1) { const params = new URLSearchParams({ checkIn, checkOut, count: String(count) }); return request<AdminRoomAvailability>(`/rooms/${encodeURIComponent(roomId)}/availability?${params}`); },
  async holdRoom(payload: HoldRoomPayload) {
    try {
      const result = await bookingRequest<{
        booking: { id: string; booking_code: string; expires_at: string; total_price: number; room_price_per_night: number; cancellation_policy: HoldRoomResponse["cancellationPolicy"]; payment_policy: HoldRoomResponse["paymentPolicy"]; cancellation_deadline: string | null };
        expires_in_seconds: number;
      }>("/bookings/hold", {
        method: "POST",
        body: JSON.stringify({
          hotel_id: payload.hotelId,
          hotel_name: payload.hotelName,
          room_type_id: payload.roomTypeId,
          room_type_name: payload.roomTypeName,
          check_in_date: payload.checkInDate,
          check_out_date: payload.checkOutDate,
          guests_count: payload.guestsCount,
          room_count: payload.roomCount,
          guest_first_name: payload.guestFirstName,
          guest_last_name: payload.guestLastName,
          guest_email: payload.guestEmail,
          guest_phone: payload.guestPhone,
          special_requests: payload.specialRequests,
        }),
      });
      publishReservationChange();
      return {
        success: true as const,
        data: {
          bookingId: result.booking.id,
          bookingCode: result.booking.booking_code,
          expiresAt: result.booking.expires_at,
          holdSeconds: result.expires_in_seconds,
          totalPrice: result.booking.total_price,
          roomPricePerNight: result.booking.room_price_per_night,
          cancellationPolicy: result.booking.cancellation_policy,
          paymentPolicy: result.booking.payment_policy,
          cancellationDeadline: result.booking.cancellation_deadline,
        },
      };
    } catch (error) {
      return { success: false as const, message: error instanceof Error ? error.message : "Booking request failed" };
    }
  },
  confirmBooking(bookingId: string) { return bookingRequest<{ success: boolean }>(`/bookings/${bookingId}/confirm`, { method: "POST" }).then(() => { publishReservationChange(); return true; }).catch(() => false); },
  async getBookingByCode(code: string) {
    const res = await bookingRequest<any>(`/bookings/code?code=${encodeURIComponent(code)}`);
    return res?.data || res;
  },
  getGuestServiceRequests(bookingId: string) { return bookingRequest<GuestServiceRequest[]>(`/bookings/${encodeURIComponent(bookingId)}/service-requests`); },
  createGuestServiceRequest(bookingId: string, requestType: string, details: string) { return bookingRequest<GuestServiceRequest>(`/bookings/${encodeURIComponent(bookingId)}/service-requests`, { method: "POST", body: JSON.stringify({ requestType, details }) }); },
  getAdminGuestServiceRequests() { return bookingRequest<GuestServiceRequest[]>("/bookings/service-requests/admin"); },
  updateGuestServiceRequestStatus(id: string, status: string) { return bookingRequest<GuestServiceRequest>(`/bookings/service-requests/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }); },
  getMyBookings() {
    return bookingRequest<{ bookings: UserBooking[]; total: number }>("/bookings/mine");
  },
  getDiningTables(restaurantId: string, startsAt: string, durationMinutes: number, partySize: number, excludeReservationId?: string) {
    const query = new URLSearchParams({
      restaurantId,
      startsAt,
      durationMinutes: String(durationMinutes),
      partySize: String(partySize),
    });
    if (excludeReservationId) query.set("excludeReservationId", excludeReservationId);
    return bookingRequest<DiningTable[]>(`/bookings/restaurant-dining/tables?${query.toString()}`);
  },
  getDiningFloorPlan(restaurantId: string) {
    const query = new URLSearchParams({ restaurantId });
    return bookingRequest<DiningFloorPlan>(`/bookings/restaurant-dining/floor-plan?${query.toString()}`);
  },
  createDiningReservation(data: {
    restaurantName: string;
    tableId: string;
    startsAt: string;
    durationMinutes: number;
    partySize: number;
    guestName: string;
    guestEmail: string;
    guestPhone: string;
    roomBookingId?: string;
    note?: string;
  }) {
    return bookingRequest<{ reservation: DiningReservation; qrToken: string }>("/bookings/restaurant-dining/reservations", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  getMyDiningReservations() {
    return bookingRequest<DiningReservation[]>("/bookings/restaurant-dining/reservations/mine");
  },
  getDiningReservation(id: string) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/reservations/${encodeURIComponent(id)}`);
  },
  updateDiningReservation(id: string, data: { tableId: string; startsAt: string; partySize: number; guestName: string; guestEmail: string; guestPhone: string }) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/reservations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  cancelDiningReservation(id: string) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/reservations/${encodeURIComponent(id)}/cancel`, { method: "POST", body: JSON.stringify({}) });
  },
  getDiningReservationQr(id: string) {
    return bookingRequest<{ reservation: DiningReservation; token: string }>(`/bookings/restaurant-dining/reservations/${encodeURIComponent(id)}/qr`);
  },
  createDiningOrder(reservationId: string, items: Array<{ menuItemId: string; quantity: number }>) {
    return bookingRequest<DiningOrder>("/bookings/restaurant-dining/orders", {
      method: "POST",
      body: JSON.stringify({ reservationId, items }),
    });
  },
  createAdminDiningOrder(reservationId: string, items: Array<{ menuItemId: string; quantity: number }>) {
    return bookingRequest<DiningOrder>("/bookings/restaurant-dining/admin/orders", {
      method: "POST",
      body: JSON.stringify({ reservationId, items }),
    });
  },
  getDiningOrder(id: string) {
    return bookingRequest<DiningOrder>(`/bookings/restaurant-dining/orders/${encodeURIComponent(id)}`);
  },
  getMyDiningOrders() {
    return bookingRequest<DiningOrder[]>("/bookings/restaurant-dining/orders/mine");
  },
  getAdminDiningOverview(restaurantId?: string) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return bookingRequest<{ reservations: DiningReservation[]; orders: DiningOrder[] }>(`/bookings/restaurant-dining/admin${query}`);
  },
  getAdminDiningOrders(restaurantId: string) {
    const query = new URLSearchParams({ restaurantId });
    return bookingRequest<AdminDiningOrder[]>(`/bookings/restaurant-dining/admin/orders?${query.toString()}`);
  },
  updateAdminDiningOrderStatus(id: string, restaurantId: string, status: DiningOrder["status"]) {
    return bookingRequest<DiningOrder>(`/bookings/restaurant-dining/admin/orders/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ restaurantId, status }),
    });
  },
  getAdminDiningFloorPlan(restaurantId: string) {
    const query = new URLSearchParams({ restaurantId });
    return bookingRequest<DiningFloorPlan>(`/bookings/restaurant-dining/admin/floor-plan?${query.toString()}`);
  },
  getAdminDiningTables(restaurantId?: string) {
    const query = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : "";
    return bookingRequest<DiningTable[]>(`/bookings/restaurant-dining/admin/tables${query}`);
  },
  updateAdminDiningFloorPlan(data: {
    restaurantId: string;
    hotelId?: string;
    floorLabel: string;
    setting: DiningFloorSetting;
    viewLabel: string;
    widthM: number;
    lengthM: number;
    walkwayStart: { x: number; y: number };
    walkwayEnd: { x: number; y: number };
    features: DiningFloorFeature[];
  }) {
    return bookingRequest<DiningFloorPlan>("/bookings/restaurant-dining/admin/floor-plan", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  createAdminDiningTable(data: {
    restaurantId: string;
    hotelId?: string;
    tableNumber: string;
    capacity: number;
    shape: "ROUND" | "SQUARE";
    layoutX: number;
    layoutY: number;
  }) {
    return bookingRequest<DiningTable>("/bookings/restaurant-dining/admin/tables", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  updateAdminDiningTable(id: string, data: {
    restaurantId: string;
    hotelId?: string;
    tableNumber: string;
    capacity: number;
    shape: "ROUND" | "SQUARE";
    layoutX: number;
    layoutY: number;
    active?: boolean;
  }) {
    return bookingRequest<DiningTable>(`/bookings/restaurant-dining/admin/tables/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },
  createDiningWalkIn(data: {
    restaurantId: string;
    tableId: string;
    startsAt: string;
    durationMinutes: number;
    partySize: number;
    guestName: string;
    guestEmail?: string;
    guestPhone: string;
    note?: string;
  }) {
    return bookingRequest<{ reservation: DiningReservation; qrToken: string }>("/bookings/restaurant-dining/admin/walk-ins", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },
  verifyDiningQr(token: string, restaurantId: string) {
    return bookingRequest<DiningReservation>("/bookings/restaurant-dining/admin/verify-qr", {
      method: "POST",
      body: JSON.stringify({ token, restaurantId }),
    });
  },
  lookupAdminDiningReservation(reference: string, restaurantId: string) {
    return bookingRequest<DiningReservation>("/bookings/restaurant-dining/admin/reservations/lookup", {
      method: "POST",
      body: JSON.stringify({ reference, restaurantId }),
    });
  },
  checkInAdminDiningReservation(id: string, restaurantId: string) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/admin/reservations/${encodeURIComponent(id)}/check-in`, {
      method: "POST",
      body: JSON.stringify({ restaurantId }),
    });
  },
  updateAdminDiningReservation(id: string, data: { restaurantId: string; tableId: string; startsAt: string; partySize: number; guestName: string; guestEmail: string; guestPhone: string }) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/admin/reservations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  cancelAdminDiningReservation(id: string, restaurantId: string) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/admin/reservations/${encodeURIComponent(id)}/cancel`, { method: "POST", body: JSON.stringify({ restaurantId }) });
  },
  checkOutAdminDiningReservation(id: string, restaurantId: string) {
    return bookingRequest<DiningReservation>(`/bookings/restaurant-dining/admin/reservations/${encodeURIComponent(id)}/check-out`, {
      method: "POST",
      body: JSON.stringify({ restaurantId }),
    });
  },
  updateDiningOrderStatus(id: string, status: DiningOrder["status"]) {
    return bookingRequest<DiningOrder>(`/bookings/restaurant-dining/admin/orders/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },
  async updateAdminBooking(bookingId: string, data: Record<string, unknown>) {
    const payload = {
      ...data,
      roomCount: data.roomCount ?? data.rooms_count,
    };
    const result = await bookingRequest<UserBooking>(`/bookings/admin/${encodeURIComponent(bookingId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    publishReservationChange();
    return result;
  },
  async updateMyBooking(bookingId: string, data: Record<string, unknown>) {
    const payload = {
      ...data,
      roomCount: data.roomCount ?? data.rooms_count,
    };
    const result = await bookingRequest<UserBooking>(`/bookings/${encodeURIComponent(bookingId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    publishReservationChange();
    return result;
  },
  async cancelBooking(bookingId: string) { const result = await bookingRequest<UserBooking>(`/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: "POST", body: JSON.stringify({}) }); publishReservationChange(); return result; },
  getMyNotifications() { return bookingRequest<UserNotification[]>("/bookings/notifications/mine"); },
  markNotificationRead(notificationId: string) { return bookingRequest<{ success: boolean }>(`/bookings/notifications/${encodeURIComponent(notificationId)}/read`, { method: "PATCH", body: JSON.stringify({}) }); },
  getPaymentByBookingCode(code: string, invoiceNumber?: string) {
    const query = new URLSearchParams({ code, ...(invoiceNumber ? { invoice: invoiceNumber } : {}) });
    return paymentRequest<any>(`/payments/lookup?${query.toString()}`);
  },
  getPaymentHistoryByBookingId(bookingId: string) {
    return paymentRequest<AdminPayment[]>(`/payments/booking/${encodeURIComponent(bookingId)}/history`);
  },
  createPaymentIntent(bookingId: string, bookingCode: string, amount: number, paymentMethod?: string, reservationChange?: { checkInDate: string; checkOutDate: string; roomCount: number }) {
    return paymentRequest<any>("/payments/intent", { method: "POST", body: JSON.stringify({ bookingId, bookingCode, amount: Number(amount), paymentMethod, ...reservationChange }) });
  },
  createRazorpayPaymentLink(bookingId: string, bookingCode: string) {
    return paymentRequest<{
      success: boolean; paymentId: string; paymentLinkId: string; shortUrl: string;
      amount: number; currency: string; smsStatus: string; expiresAt: string;
    }>("/payments/payment-links", { method: "POST", body: JSON.stringify({ bookingId, bookingCode }) });
  },
  checkRazorpayPaymentLink(paymentId: string, paymentLinkId: string) {
    return paymentRequest<{ success: boolean; paid: boolean; status?: string; billNumber?: string }>(
      `/payments/payment-links/${encodeURIComponent(paymentLinkId)}/check`,
      { method: "POST", body: JSON.stringify({ paymentId }) },
    );
  },
  createRestaurantOrderPaymentIntent(orderId: string, paymentMethod?: string) {
    return paymentRequest<{
      success: boolean; clientSecret: string; paymentId: string; amount: number; currency: string; orderCode: string; demoMode: boolean;
      provider: string; razorpayOrderId?: string; razorpayKeyId?: string;
    }>(
      "/payments/restaurant-orders/intent",
      { method: "POST", body: JSON.stringify({ orderId, paymentMethod }) },
    );
  },
  confirmRestaurantOrderPayment(data: {
    paymentId: string;
    paymentMethod?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) {
    return paymentRequest<{ success: boolean; message: string; payment: any; billNumber?: string; receiptUrl?: string; demoMode?: boolean }>(
      "/payments/restaurant-orders/confirm",
      { method: "POST", body: JSON.stringify(data) },
    );
  },
  getRestaurantOrderBill(orderId: string) {
    return paymentRequest<RestaurantOrderBill>(`/payments/restaurant-orders/${encodeURIComponent(orderId)}/bill`);
  },
  confirmPaymentIntent(data: string | { paymentId: string; paymentMethod?: string;[key: string]: unknown }) {
    const body = typeof data === "string" ? { paymentId: data } : data;
    return paymentRequest<{ success: boolean; message: string; payment: any; billNumber?: string; receiptUrl?: string }>("/payments/confirm", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },
  refundPayment(paymentId: string, amount: number, reason = "Room count modification refund") {
    return paymentRequest<{ success: boolean; message: string; refund: any }>("/payments/refund", {
      method: "POST",
      body: JSON.stringify({ paymentId, amount, reason }),
    });
  },
  getUserProfile(userId = "default-guest") { return request<any>("/users/me", { headers: { "x-user-id": userId } }); },
  updateUserProfile(data: Record<string, unknown>, userId = "default-guest") { return request<any>("/users/me", { method: "PATCH", headers: { "x-user-id": userId }, body: JSON.stringify(data) }); },
  getWishlist(userId = "default-guest") { return request<any[]>("/users/me/wishlist", { headers: { "x-user-id": userId } }); },
  addWishlist(hotelId: string, userId = "default-guest") { return request<any>("/users/me/wishlist", { method: "POST", headers: { "x-user-id": userId }, body: JSON.stringify({ hotelId }) }); },
  removeWishlist(hotelId: string, userId = "default-guest") { return request<any>(`/users/me/wishlist/${encodeURIComponent(hotelId)}`, { method: "DELETE", headers: { "x-user-id": userId } }); },
  getHousekeepingTasks(hotelId: string) { return request<any[]>(`/housekeeping/hotel/${hotelId}`); },
  getHotelReviews(hotelId: string) { return request<PublicReview[]>(`/reviews/hotel/${encodeURIComponent(hotelId)}`); },
  getHotelReviewStats(hotelId: string) { return request<HotelReviewStats>(`/reviews/hotel/${encodeURIComponent(hotelId)}/stats`); },
  getMyReview(bookingCode: string) { return request<PublicReview | null>(`/reviews/mine?bookingCode=${encodeURIComponent(bookingCode)}`); },
  createReview(data: { hotelId: string; bookingCode: string; rating: number; title?: string; comment: string }) { return request<PublicReview>("/reviews", { method: "POST", body: JSON.stringify(data) }); },
  getEmployees(departmentId?: string) { return request<any[]>(`/employees${departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : ""}`); },
  getDepartments() { return request<any[]>("/departments"); },
  getQRPass(bookingIdOrCode: string) {
    return bookingRequest<{ success: boolean; data: QRPassResponse }>(`/bookings/${encodeURIComponent(bookingIdOrCode)}/qr-pass`);
  },
  verifyQRPass(token: string) {
    return bookingRequest<VerifyQRResponse>("/bookings/verify-qr", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  },
  async getAnalyticsOverview() {
    const overview = await request<Record<string, unknown>>("/analytics/overview");
    if (!getAdminDataScope()) return overview;
    const hotels = Array.isArray(overview.hotels)
      ? scopeByHotel(overview.hotels as AdminHotel[], (hotel) => hotel.slug || hotel._id)
      : overview.hotels;
    const rooms = Array.isArray(overview.rooms)
      ? scopeByHotel(overview.rooms as AdminRoom[], (room) => room.hotelId)
      : overview.rooms;
    const reservations = Array.isArray(overview.reservations)
      ? scopeByHotel(overview.reservations as AdminBooking[], (booking) => booking.hotel_id)
      : overview.reservations;
    const employees = Array.isArray(overview.employees)
      ? scopeAdminEmployees(overview.employees as AdminEmployee[])
      : overview.employees;
    const tasks = Array.isArray(overview.tasks)
      ? scopeByDepartmentOrHotel(overview.tasks as HousekeepingTask[], (task) => task.departmentId, (task) => task.hotelId)
      : overview.tasks;
    return { ...overview, hotels, rooms, reservations, employees, tasks };
  },
};

export interface AdminPayment {
  id: string;
  bookingId?: string;
  hotelId?: string;
  bookingCode: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  paymentMethod?: string | null;
  receiptUrl?: string | null;
  metadata?: {
    billNumber?: string;
    invoiceNumber?: string;
    transactionId?: string;
    guestName?: string;
    hotelName?: string;
    [key: string]: unknown;
  } | null;
  createdAt: string;
  refunds?: { amount: number; status: string }[];
}
export interface RestaurantOrderPaymentRecord {
  id: string;
  bookingId: string;
  bookingCode: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  paymentMethod?: string | null;
  receiptUrl?: string | null;
  metadata?: { billNumber?: string; transactionId?: string; [key: string]: unknown } | null;
  createdAt: string;
  paidAt?: string | null;
  hotelId?: string;
  hotelName?: string;
  restaurantId?: string;
  restaurantName?: string;
  reservationCode?: string;
  tableNumber?: string;
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
  orderStatus?: string;
  orderTotal?: number;
  items?: Array<{ menuItemId?: string; name: string; quantity: number; unitPrice: number; lineTotal: number }>;
}
export interface RestaurantOrderBill {
  billNumber?: string;
  transactionId?: string;
  paymentId: string;
  orderId: string;
  orderCode: string;
  reservationId: string;
  restaurantId: string;
  hotelId: string;
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
  orderTotal: number;
  amountPaid: number;
  currency: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  provider: string;
  paidAt: string;
  receiptUrl?: string | null;
}
export interface AdminReview { _id: string; hotelId: string; userName: string; rating: number; title?: string; comment: string; bookingCode?: string; verifiedBooking?: boolean; helpfulCount?: number; isApproved: boolean; isHidden: boolean; createdAt: string; }

export interface QRPassResponse {
  token: string;
  booking: AdminBooking;
  digitalPass: {
    wifiSsid: string;
    wifiPassword: string;
    hotelPhone: string;
    emergencyPhone: string;
    frontDesk: string;
    digitalPassMode: string;
    roomAssigned: string;
  };
}

export interface VerifyQRResponse {
  success: boolean;
  message: string;
  alreadyCheckedIn: boolean;
  data: AdminBooking;
}

