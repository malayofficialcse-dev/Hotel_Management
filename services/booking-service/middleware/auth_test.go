package middleware

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRequireAdminDoesNotTrustForwardedIdentityHeaders(t *testing.T) {
	called := false
	protected := RequireAdmin("http://127.0.0.1:1")(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		called = true
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/bookings/admin", nil)
	req.Header.Set("Authorization", "Bearer unverified-token")
	req.Header.Set("x-user-id", "00000000-0000-4000-8000-000000000001")
	req.Header.Set("x-user-role", "ADMIN")
	response := httptest.NewRecorder()

	protected.ServeHTTP(response, req)

	if called {
		t.Fatal("protected handler ran with only unverified forwarded headers")
	}
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unverified token, got %d", response.Code)
	}
}

func TestRequireAdminAllowsHotelHeadRole(t *testing.T) {
	authServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"valid":true,"user":{"id":"00000000-0000-4000-8000-000000000001","role":"HOTEL_HEAD","hotelId":"assigned-hotel"}}`)
	}))
	defer authServer.Close()

	called := false
	protected := RequireAdmin(authServer.URL)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		called = true
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/bookings/admin", nil)
	req.Header.Set("Authorization", "Bearer hotel-head-token")
	response := httptest.NewRecorder()

	protected.ServeHTTP(response, req)

	if !called || response.Code != http.StatusOK {
		t.Fatalf("hotel head was not allowed through scoped admin route: called=%v status=%d", called, response.Code)
	}
}
