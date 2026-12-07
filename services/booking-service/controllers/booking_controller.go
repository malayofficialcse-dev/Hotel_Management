package controllers

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"

	"booking-service/middleware"
	"booking-service/models"
	"booking-service/services"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type BookingController struct {
	bookingService *services.BookingService
}

func NewBookingController(bookingService *services.BookingService) *BookingController {
	return &BookingController{bookingService: bookingService}
}

func mayAccessBooking(r *http.Request, booking *models.Booking) bool {
	if booking == nil {
		return false
	}
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	if role == "ADMIN" || role == "SUPER_ADMIN" {
		return true
	}
	if role != "CUSTOMER" {
		hotelID, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
		return hotelID != "" && hotelID == booking.HotelID
	}
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	return ok && booking.UserID != nil && *booking.UserID == userID
}

func (c *BookingController) HealthCheck(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "UP",
		"service": "booking-service",
		"engine":  "Go/Chi + pgx",
		"port":    8005,
	})
}

func (c *BookingController) HoldRoom(w http.ResponseWriter, r *http.Request) {
	var req models.HoldBookingRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Invalid payload: " + err.Error()})
		return
	}

	var userID *uuid.UUID
	if val := r.Context().Value(middleware.UserIDKey); val != nil {
		if uid, ok := val.(uuid.UUID); ok {
			userID = &uid
		}
	}

	resp, err := c.bookingService.HoldRoom(r.Context(), &req, userID)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		status := http.StatusBadRequest
		if errors.Is(err, services.ErrNoRoomsLeft) || errors.Is(err, services.ErrLockUnavailable) {
			status = http.StatusConflict
		} else if strings.Contains(err.Error(), "inventory check") {
			status = http.StatusServiceUnavailable
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": resp})
}

func (c *BookingController) ConfirmBooking(w http.ResponseWriter, r *http.Request) {
	internalSecret := strings.TrimSpace(os.Getenv("INTERNAL_SERVICE_SECRET"))
	providedSecret := r.Header.Get("X-Internal-Service-Secret")
	hasValidInternalSecret := internalSecret != "" &&
		len(providedSecret) == len(internalSecret) &&
		subtle.ConstantTimeCompare([]byte(providedSecret), []byte(internalSecret)) == 1

	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	roleUpper := strings.ToUpper(strings.TrimSpace(role))
	isAuthorizedStaff := roleUpper == "ADMIN" || roleUpper == "SUPER_ADMIN" || roleUpper == "HOTEL_HEAD" || roleUpper == "HOTEL_MANAGER" || roleUpper == "STAFF" || roleUpper == "HOTEL_STAFF"
	if !hasValidInternalSecret && !isAuthorizedStaff {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Only payment confirmation or authorized staff may confirm a reservation"})
		return
	}

	idStr := chi.URLParam(r, "id")
	bookingID, err := uuid.Parse(idStr)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Invalid booking UUID"})
		return
	}

	current, err := c.bookingService.GetBookingByID(r.Context(), bookingID)
	if err != nil || !mayAccessBooking(r, current) {
		http.Error(w, `{"success":false,"message":"Booking not found"}`, http.StatusNotFound)
		return
	}
	booking, err := c.bookingService.ConfirmBooking(r.Context(), bookingID)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "Booking confirmed successfully",
		"data":    booking,
	})
}

func (c *BookingController) CancelBooking(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	bookingID, err := uuid.Parse(idStr)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Invalid booking UUID"})
		return
	}

	var requesterID *uuid.UUID
	if val := r.Context().Value(middleware.UserIDKey); val != nil {
		if uid, ok := val.(uuid.UUID); ok {
			requesterID = &uid
		}
	}
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	hotelScope, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
	if role != "CUSTOMER" && role != "ADMIN" && hotelScope == "" {
		http.Error(w, `{"success":false,"message":"Your staff account is not assigned to a hotel"}`, http.StatusForbidden)
		return
	}
	booking, err := c.bookingService.CancelBooking(r.Context(), bookingID, requesterID, hotelScope, role != "CUSTOMER")
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		status := http.StatusBadRequest
		if errors.Is(err, services.ErrNotAuthorized) {
			status = http.StatusForbidden
		}
		if errors.Is(err, services.ErrBookingNotFound) {
			status = http.StatusNotFound
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "message": "Booking cancelled successfully", "data": booking})
}

func (c *BookingController) UpdateMyBooking(w http.ResponseWriter, r *http.Request) {
	var userID uuid.UUID
	if val := r.Context().Value(middleware.UserIDKey); val != nil {
		if uid, ok := val.(uuid.UUID); ok {
			userID = uid
		}
	}
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	hotelScope, _ := r.Context().Value(middleware.UserHotelIDKey).(string)

	roleUpper := strings.ToUpper(strings.TrimSpace(role))
	isAdmin := roleUpper == "ADMIN" || roleUpper == "SUPER_ADMIN"
	isStaff := isAdmin || roleUpper == "HOTEL_HEAD" || roleUpper == "HOTEL_MANAGER" || roleUpper == "STAFF" || roleUpper == "HOTEL_STAFF"

	bookingID, err := uuid.Parse(chi.URLParam(r, "id"))
	var input models.UpdateBookingRequest
	if err != nil || json.NewDecoder(r.Body).Decode(&input) != nil {
		http.Error(w, `{"success":false,"message":"Invalid reservation update"}`, http.StatusBadRequest)
		return
	}
	booking, err := c.bookingService.UpdateGuestBooking(r.Context(), bookingID, userID, isStaff, isAdmin, hotelScope, &input)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, services.ErrNoRoomsLeft) {
			status = http.StatusConflict
		}
		if errors.Is(err, services.ErrNotAuthorized) {
			status = http.StatusForbidden
		}
		if errors.Is(err, services.ErrBookingNotFound) {
			status = http.StatusNotFound
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": booking})
}

func (c *BookingController) ListMyNotifications(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	if !ok {
		http.Error(w, `{"success":false,"message":"Authentication required"}`, http.StatusUnauthorized)
		return
	}
	items, err := c.bookingService.GetGuestNotifications(r.Context(), userID)
	if err != nil {
		http.Error(w, `{"success":false,"message":"Could not load notifications"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": items})
}

func (c *BookingController) MarkMyNotificationRead(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	notificationID, err := uuid.Parse(chi.URLParam(r, "notificationId"))
	if !ok || err != nil {
		http.Error(w, `{"success":false,"message":"Invalid notification"}`, http.StatusBadRequest)
		return
	}
	if err := c.bookingService.MarkGuestNotificationRead(r.Context(), notificationID, userID); err != nil {
		http.Error(w, `{"success":false,"message":"Could not update notification"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]bool{"success": true})
}

func (c *BookingController) GetBookingByID(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	bookingID, err := uuid.Parse(idStr)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Invalid booking UUID"})
		return
	}

	booking, err := c.bookingService.GetBookingByID(r.Context(), bookingID)
	if err != nil || !mayAccessBooking(r, booking) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Booking not found"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": booking})
}

func (c *BookingController) GetBookingByCode(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	if code == "" {
		code = chi.URLParam(r, "*")
	}
	if code == "" {
		code = r.URL.Query().Get("code")
	}
	booking, err := c.bookingService.GetBookingByCode(r.Context(), code)
	if err != nil || !mayAccessBooking(r, booking) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Booking not found"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": booking})
}

func (c *BookingController) ListAdminBookings(w http.ResponseWriter, r *http.Request) {
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	roleUpper := strings.ToUpper(strings.TrimSpace(role))
	hotelScope, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
	if roleUpper != "ADMIN" && roleUpper != "SUPER_ADMIN" && hotelScope == "" {
		http.Error(w, `{"success":false,"message":"Your staff account is not assigned to a hotel"}`, http.StatusForbidden)
		return
	}
	if roleUpper == "ADMIN" || roleUpper == "SUPER_ADMIN" {
		hotelScope = ""
	}

	pageStr := r.URL.Query().Get("page")
	limitStr := r.URL.Query().Get("limit")
	var page, limit int
	if pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil {
			page = p
		}
	}
	if limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil {
			limit = l
		}
	}

	result, err := c.bookingService.GetAdminBookings(r.Context(), page, limit, hotelScope)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Could not load reservations"})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": result})
}

func (c *BookingController) ListMyBookings(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	if !ok {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Authentication required"})
		return
	}

	bookings, err := c.bookingService.GetUserBookings(r.Context(), userID)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Could not load your bookings"})
		return
	}

	result := &models.BookingListResponse{Bookings: bookings, Total: len(bookings)}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": result})
}

func (c *BookingController) CreateGuestServiceRequest(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	bookingID, parseErr := uuid.Parse(chi.URLParam(r, "id"))
	var payload struct {
		RequestType string `json:"requestType"`
		Details     string `json:"details"`
	}
	if !ok || parseErr != nil || json.NewDecoder(r.Body).Decode(&payload) != nil {
		http.Error(w, `{"success":false,"message":"Invalid request"}`, http.StatusBadRequest)
		return
	}
	payload.RequestType = strings.TrimSpace(payload.RequestType)
	payload.Details = strings.TrimSpace(payload.Details)
	allowed := map[string]bool{"EXTRA_TOWELS": true, "HOUSEKEEPING": true, "MAINTENANCE": true, "LATE_CHECKOUT": true, "ACCESSIBILITY": true, "OTHER": true}
	if !allowed[payload.RequestType] || len(payload.Details) > 500 {
		http.Error(w, `{"success":false,"message":"Choose a valid request type and keep details under 500 characters"}`, http.StatusBadRequest)
		return
	}
	item, err := c.bookingService.CreateGuestServiceRequest(r.Context(), bookingID, userID, payload.RequestType, payload.Details)
	if err != nil {
		http.Error(w, `{"success":false,"message":"Booking not found, unavailable, or not yours"}`, http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": item})
}

func (c *BookingController) ListGuestServiceRequests(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(middleware.UserIDKey).(uuid.UUID)
	bookingID, parseErr := uuid.Parse(chi.URLParam(r, "id"))
	if !ok || parseErr != nil {
		http.Error(w, `{"success":false,"message":"Invalid request"}`, http.StatusBadRequest)
		return
	}
	items, err := c.bookingService.ListGuestServiceRequests(r.Context(), bookingID, userID)
	if err != nil {
		http.Error(w, `{"success":false,"message":"Could not load requests"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": items})
}

func (c *BookingController) ListAdminGuestServiceRequests(w http.ResponseWriter, r *http.Request) {
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	hotelID, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
	if role != "ADMIN" && hotelID == "" {
		http.Error(w, `{"success":false,"message":"Your staff account is not assigned to a hotel"}`, http.StatusForbidden)
		return
	}
	if role == "ADMIN" {
		hotelID = ""
	}
	items, err := c.bookingService.ListAllGuestServiceRequests(r.Context(), hotelID)
	if err != nil {
		http.Error(w, `{"success":false,"message":"Could not load guest service requests"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": items})
}

func (c *BookingController) UpdateGuestServiceRequestStatus(w http.ResponseWriter, r *http.Request) {
	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	hotelID, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
	if role != "ADMIN" && hotelID == "" {
		http.Error(w, `{"success":false,"message":"Your staff account is not assigned to a hotel"}`, http.StatusForbidden)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "requestId"))
	var payload struct {
		Status string `json:"status"`
	}
	if err != nil || json.NewDecoder(r.Body).Decode(&payload) != nil {
		http.Error(w, `{"success":false,"message":"Invalid request"}`, http.StatusBadRequest)
		return
	}
	allowed := map[string]bool{"ACKNOWLEDGED": true, "IN_PROGRESS": true, "COMPLETED": true, "DECLINED": true}
	if !allowed[payload.Status] {
		http.Error(w, `{"success":false,"message":"Invalid request status"}`, http.StatusBadRequest)
		return
	}
	if role == "ADMIN" {
		hotelID = ""
	}
	item, err := c.bookingService.UpdateGuestServiceRequestStatus(r.Context(), id, payload.Status, hotelID)
	if err != nil {
		http.Error(w, `{"success":false,"message":"Request not found for your property"}`, http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": item})
}

func (c *BookingController) GetBookedRoomCount(w http.ResponseWriter, r *http.Request) {
	roomTypeID := chi.URLParam(r, "roomTypeId")
	checkIn := r.URL.Query().Get("checkIn")
	checkOut := r.URL.Query().Get("checkOut")

	count, err := c.bookingService.GetOverlappingCount(r.Context(), roomTypeID, checkIn, checkOut)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "count": count})
}

func (c *BookingController) GetAvailabilityCalendar(w http.ResponseWriter, r *http.Request) {
	roomTypeID := r.URL.Query().Get("roomTypeId")
	if roomTypeID == "" {
		roomTypeID = chi.URLParam(r, "roomTypeId")
	}
	calendar, err := c.bookingService.GetAvailabilityCalendar(r.Context(), roomTypeID, r.URL.Query().Get("startDate"), r.URL.Query().Get("endDate"))
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "inventory check") || strings.Contains(err.Error(), "load availability calendar") {
			status = http.StatusServiceUnavailable
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "data": calendar})
}

func (c *BookingController) GetQRPass(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	idOrCode := chi.URLParam(r, "id")
	if idOrCode == "" {
		idOrCode = r.URL.Query().Get("id")
	}
	if idOrCode == "" {
		idOrCode = r.URL.Query().Get("code")
	}

	var bookingID uuid.UUID
	var err error

	bookingID, err = uuid.Parse(idOrCode)
	if err != nil {
		// Try to lookup by booking code
		booking, getErr := c.bookingService.GetBookingByCode(r.Context(), idOrCode)
		if getErr != nil {
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Booking not found"})
			return
		}
		bookingID = booking.ID
		if !mayAccessBooking(r, booking) {
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Booking not found"})
			return
		}
	}
	if parsed, getErr := c.bookingService.GetBookingByID(r.Context(), bookingID); getErr != nil || !mayAccessBooking(r, parsed) {
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Booking not found"})
		return
	}

	token, booking, err := c.bookingService.GenerateQRPass(r.Context(), bookingID)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}

	// Generate digital room pass details
	passInfo := map[string]interface{}{
		"token":   token,
		"booking": booking,
		"digitalPass": map[string]interface{}{
			"wifiSsid":        fmt.Sprintf("StayEase_%s", strings.ReplaceAll(booking.HotelName, " ", "")),
			"wifiPassword":    "StayEase@" + booking.CheckInDate.Format("2006"),
			"hotelPhone":      "+91 832 245 6789",
			"emergencyPhone":  "+91 832 245 9999",
			"frontDesk":       "Dial 9 / Lobby Tower A",
			"digitalPassMode": "HMAC-SHA256 Signed FastPass",
			"roomAssigned":    booking.RoomTypeName,
		},
	}

	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"data":    passInfo,
	})
}

type verifyQRRequest struct {
	Token string `json:"token"`
}

func (c *BookingController) VerifyQRPass(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	role, _ := r.Context().Value(middleware.UserRoleKey).(string)
	hotelScope, _ := r.Context().Value(middleware.UserHotelIDKey).(string)
	roleUpper := strings.ToUpper(strings.TrimSpace(role))
	if roleUpper != "ADMIN" && roleUpper != "SUPER_ADMIN" && hotelScope == "" {
		w.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Your staff account is not assigned to a hotel"})
		return
	}

	var req verifyQRRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Token) == "" {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Valid token required in body"})
		return
	}

	booking, alreadyCheckedIn, err := c.bookingService.CheckInByQR(r.Context(), req.Token)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": err.Error()})
		return
	}
	if roleUpper != "ADMIN" && roleUpper != "SUPER_ADMIN" && booking != nil && booking.HotelID != hotelScope {
		w.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "Not authorized to check in guests for this property"})
		return
	}

	message := "Guest checked in successfully. Digital Room Pass validated."
	if alreadyCheckedIn {
		message = "Guest is already checked in. Pass is active and valid."
	}

	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success":          true,
		"message":          message,
		"alreadyCheckedIn": alreadyCheckedIn,
		"data":             booking,
	})
}
