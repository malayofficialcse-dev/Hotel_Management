export const AUTH_ROUTES = {
  BASE: "/api/v1/auth",
  HEALTH: "/api/v1/auth/health",
  REGISTER: "/api/v1/auth/register",
  LOGIN: "/api/v1/auth/login",
  GOOGLE: "/api/v1/auth/google",
  GOOGLE_URL: "/api/v1/auth/google/url",
  GOOGLE_CALLBACK: "/api/v1/auth/google/callback",
  GOOGLE_TOKEN: "/api/v1/auth/google/token",
  REFRESH: "/api/v1/auth/refresh",
  VALIDATE: "/api/v1/auth/validate",
  LOGOUT: "/api/v1/auth/logout",
} as const;

export type AuthRoutes = typeof AUTH_ROUTES;

