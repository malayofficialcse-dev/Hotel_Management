import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;
export function getSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  if (!client) {
    // This app keeps sessions in the browser (localStorage) and has no SSR cookie auth.
    // Implicit browser callbacks avoid requiring a PKCE verifier to survive an email round trip.
    client = createClient(url, key, { auth: { flowType: "implicit", autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } });
    client.auth.onAuthStateChange((_event, session) => {
      if (typeof window === "undefined") return;
      if (session) {
        window.localStorage.setItem("stayease-token", session.access_token);
        window.localStorage.setItem("stayease-refresh-token", session.refresh_token);
      } else {
        window.localStorage.removeItem("stayease-token");
        window.localStorage.removeItem("stayease-refresh-token");
        window.localStorage.removeItem("stayease-user");
      }
      window.dispatchEvent(new Event("stayease-user-updated"));
    });
  }
  return client;
}
