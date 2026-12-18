"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { getSupabaseBrowserClient } from "@/lib/supabase";

function CallbackContent() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const oauthError = params.get("error_description") || params.get("error");
        if (oauthError) throw new Error(oauthError);
        const code = params.get("code");
        if (code) {
          const { error: exchangeError } = await getSupabaseBrowserClient().auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        }
        const { data, error: sessionError } = await getSupabaseBrowserClient().auth.getSession();
        if (sessionError || !data.session) throw sessionError || new Error("No active Supabase session was returned.");
        const synced = await api.syncSupabaseSession(data.session.access_token, data.session.refresh_token);
        if (synced.mfaRequired) { if (active) router.replace("/auth/login?mfa=required"); return; }
        const destination = params.get("returnUrl");
        if (active) router.replace(destination?.startsWith("/") && !destination.startsWith("//") ? destination : "/");
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Unable to complete sign in."); }
    })();
    return () => { active = false; };
  }, [params, router]);
  return <main className="flex min-h-screen items-center justify-center p-8 text-center"><div><h1 className="text-xl font-semibold">{error ? "Sign in could not be completed" : "Completing sign in…"}</h1>{error && <p className="mt-3 text-sm text-red-700">{error}</p>}{error && <button onClick={() => router.replace("/auth/login")} className="mt-5 rounded bg-forest px-5 py-2 text-white">Back to sign in</button>}</div></main>;
}

export default function AuthCallbackPage() { return <Suspense><CallbackContent /></Suspense>; }
