"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter(); const params = useSearchParams(); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { (async () => { try { if (params.get("code")) { const { error: e } = await getSupabaseBrowserClient().auth.exchangeCodeForSession(params.get("code")!); if (e) throw e; } const { data, error: e } = await getSupabaseBrowserClient().auth.getSession(); if (e || !data.session) throw e || new Error("Recovery link is invalid or expired."); await api.syncSupabaseSession(data.session.access_token, data.session.refresh_token); setReady(true); } catch (e) { setError(e instanceof Error ? e.message : "Invalid recovery link."); } })(); }, [params]);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); setError(""); try { await api.updatePassword(password); await getSupabaseBrowserClient().auth.signOut(); api.logout(); router.replace("/auth/login?passwordReset=success"); } catch (e) { setError(e instanceof Error ? e.message : "Unable to update password."); } finally { setBusy(false); } }
  return <main className="flex min-h-screen items-center justify-center bg-[#f6f5f2] p-6"><form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 shadow"><h1 className="text-2xl font-bold">Choose a new password</h1><input required minLength={8} type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" className="h-11 w-full rounded border px-3" />{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button disabled={!ready || busy} className="h-11 w-full rounded bg-forest font-semibold text-white disabled:opacity-50">{busy ? "Updating…" : "Update password"}</button></form></main>;
}
