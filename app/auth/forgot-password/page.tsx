"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api-client";
import { authErrorMessage } from "@/lib/auth-errors";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState(""); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); setError(""); try { const result = await api.requestPasswordReset(email); setMessage(result.message); } catch (e) { setError(authErrorMessage(e, "Unable to send recovery link.")); } finally { setBusy(false); } }
  return <main className="flex min-h-screen items-center justify-center bg-[#f6f5f2] p-6"><form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 shadow"><h1 className="text-2xl font-bold">Reset your password</h1><p className="text-sm text-stone-600">We’ll email a secure recovery link if an account exists.</p><input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" className="h-11 w-full rounded border px-3" />{message && <p role="status" className="text-sm text-emerald-700">{message}</p>}{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button disabled={busy} className="h-11 w-full rounded bg-forest font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Send recovery link"}</button><Link className="block text-center text-sm underline" href="/auth/login">Back to sign in</Link></form></main>;
}
