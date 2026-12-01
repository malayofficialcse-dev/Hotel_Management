package middleware

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type validateResponse struct {
	Valid bool `json:"valid"`
	User  *struct {
		ID   string `json:"id"`
		Role string `json:"role"`
	} `json:"user"`
}

func RequireStaff(authServiceURL string) func(http.Handler) http.Handler {
	client := &http.Client{Timeout: 4 * time.Second}
	baseURL := strings.TrimRight(authServiceURL, "/")

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := r.Header.Get("Authorization")
			if authHeader == "" || !strings.HasPrefix(authHeader, "Bearer ") {
				http.Error(w, `{"error":"unauthorized","message":"missing or invalid token"}`, http.StatusUnauthorized)
				return
			}
			token := strings.TrimPrefix(authHeader, "Bearer ")
			body, _ := json.Marshal(map[string]string{"token": token})
			req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, baseURL+"/internal/auth/validate", strings.NewReader(string(body)))
			if err != nil {
				http.Error(w, `{"error":"auth_error"}`, http.StatusServiceUnavailable)
				return
			}
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err != nil {
				http.Error(w, `{"error":"auth_service_unavailable"}`, http.StatusServiceUnavailable)
				return
			}
			defer resp.Body.Close()
			if resp.StatusCode != http.StatusOK {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}
			var res validateResponse
			if err := json.NewDecoder(resp.Body).Decode(&res); err != nil || !res.Valid || res.User == nil {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}
			role := strings.ToUpper(strings.TrimSpace(res.User.Role))
			if role == "" || role == "CUSTOMER" {
				http.Error(w, `{"error":"forbidden","message":"staff or administrator access required"}`, http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
