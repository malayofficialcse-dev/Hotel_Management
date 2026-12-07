package services

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestValidateGuestCapacity(t *testing.T) {
	tests := []struct {
		name     string
		guests   int
		rooms    int
		capacity int
		wantErr  string
	}{
		{name: "one room at capacity", guests: 2, rooms: 1, capacity: 2},
		{name: "multiple rooms at total capacity", guests: 4, rooms: 2, capacity: 2},
		{name: "zero guests", guests: 0, rooms: 1, capacity: 2, wantErr: "guests_count must be at least 1"},
		{name: "over capacity", guests: 3, rooms: 1, capacity: 2, wantErr: "guest count exceeds this room's capacity"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateGuestCapacity(tt.guests, tt.rooms, tt.capacity)
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("validateGuestCapacity() error = %v, want nil", err)
				}
				return
			}
			if err == nil || err.Error() != tt.wantErr {
				t.Fatalf("validateGuestCapacity() error = %v, want %q", err, tt.wantErr)
			}
		})
	}
}

func TestFetchInventoryReturnsRoomPrice(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got, want := r.URL.Path, "/internal/rooms/room-id/inventory"; got != want {
			t.Errorf("request path = %q, want %q", got, want)
		}
		_, _ = fmt.Fprint(w, `{"inventory":4,"capacity":3,"pricePerNight":125.5}`)
	}))
	defer server.Close()

	service := &BookingService{hotelServiceURL: server.URL}
	inventory, price, capacity, err := service.fetchInventory(context.Background(), "room-id")
	if err != nil {
		t.Fatalf("fetchInventory() error = %v", err)
	}
	if inventory != 4 {
		t.Errorf("inventory = %d, want 4", inventory)
	}
	if price != 125.5 {
		t.Errorf("price = %v, want 125.5", price)
	}
	if capacity != 3 {
		t.Errorf("capacity = %d, want 3", capacity)
	}
}
