export type BookingStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CANCELLED"
  | "EXPIRED"
  | "CHECKED_IN"
  | "CHECKED_OUT";

export interface Booking {
  id: string;
  booking_code: string;
  user_id?: string;
  hotel_id: string;
  hotel_name: string;
  room_type_id: string;
  room_type_name: string;
  check_in_date: Date | string;
  check_out_date: Date | string;
  total_nights: number;
  guests_count: number;
  room_count: number;
  room_price_per_night: number;
  taxes_and_fees: number;
  total_price: number;
  cancellation_policy: "FREE_24_HOURS" | "FREE_48_HOURS" | "NON_REFUNDABLE";
  payment_policy: "PAY_NOW" | "PAY_AT_PROPERTY";
  cancellation_deadline: Date | string | null;
  status: BookingStatus;
  guest_first_name: string;
  guest_last_name: string;
  guest_email: string;
  guest_phone: string;
  special_requests?: string;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface HoldBookingInput {
  hotel_id?: string;
  hotelId?: string;
  hotel_name?: string;
  hotelName?: string;
  room_type_id?: string;
  room_id?: string;
  roomTypeId?: string;
  room_type_name?: string;
  roomTypeName?: string;
  check_in_date?: string;
  check_in?: string;
  checkInDate?: string;
  check_out_date?: string;
  check_out?: string;
  checkOutDate?: string;
  guests_count?: number;
  guestsCount?: number;
  room_count?: number;
  roomCount?: number;
  guest_first_name?: string;
  guestFirstName?: string;
  guest_last_name?: string;
  guestLastName?: string;
  guest_name?: string;
  guestName?: string;
  guest_email?: string;
  guestEmail?: string;
  guest_phone?: string;
  guestPhone?: string;
  special_requests?: string;
  specialRequests?: string;
}

export interface NormalizedHoldBooking {
  hotelId: string;
  hotelName: string;
  roomTypeId: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  guestsCount: number;
  roomCount: number;
  guestFirstName: string;
  guestLastName: string;
  guestEmail: string;
  guestPhone: string;
  specialRequests: string;
}

export interface UpdateBookingInput {
  checkInDate?: string;
  checkOutDate?: string;
  guestsCount?: number;
  roomCount?: number;
  guestFirstName?: string;
  guestLastName?: string;
  guestPhone?: string;
  specialRequests?: string;
}

export interface GuestServiceRequest {
  id: string;
  bookingId: string;
  userId?: string;
  requestType: string;
  details: string;
  status: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  hotelId?: string;
  hotelName?: string;
  bookingCode?: string;
  guestName?: string;
  guestEmail?: string;
  checkIn?: Date | string;
  checkOut?: Date | string;
}

export interface GuestNotification {
  id: string;
  bookingId?: string;
  eventType: string;
  title: string;
  message: string;
  createdAt: Date | string;
  readAt?: Date | string | null;
}

export interface BookingList {
  bookings: Booking[];
  total: number;
  page?: number;
  limit?: number;
  total_pages?: number;
}

export interface AvailabilityCalendarDay {
  date: string;
  bookedInventory: number;
  availableInventory: number;
  isAvailable: boolean;
  status: "AVAILABLE" | "FULL" | "LIMITED" | "PARTIALLY_BOOKED";
}

export interface AvailabilityCalendar {
  roomTypeId: string;
  startDate: string;
  endDate: string;
  totalInventory: number;
  days: AvailabilityCalendarDay[];
}
