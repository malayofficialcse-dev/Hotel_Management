"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { FigmaIcon } from "@/components/figma-icon";
import { GoogleAuthButton } from "@/components/google-auth-button";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { AuthSplitLayout } from "@/app/auth/auth-split-layout";
import { authErrorMessage } from "@/lib/auth-errors";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnUrl = searchParams.get("returnUrl");
  const oauthError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [emailMessage, setEmailMessage] = useState("");
  const [mfa, setMfa] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [emailCode, setEmailCode] = useState("");

  async function sendMagicLink() {
    setLoading(true); setError(""); setEmailMessage("");
    try { const result = await api.sendEmailOtp(email); setEmailMessage(result.message); setOtpSent(true); }
    catch (e) { setError(authErrorMessage(e, "Unable to send sign-in code.")); }
    finally { setLoading(false); }
  }

  async function verifyEmailCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError("");
    try { await api.verifyEmailOtp(email, emailCode); router.replace(returnUrl || "/"); }
    catch (e) { setError(authErrorMessage(e, "Unable to verify email code.")); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    if (oauthError) setError(oauthError);
  }, [oauthError]);

  useEffect(() => {
    if (searchParams.get("mfa") !== "required") return;
    (async () => {
      try {
        const factors = await api.getMfaFactors();
        const factor = [...(factors.totp || []), ...(factors.phone || [])].find((item: any) => item.status === "verified");
        if (!factor) throw new Error("No verified second factor is available for this account.");
        const challenge = await api.challengeMfa(factor.id);
        setMfa({ factorId: factor.id, challengeId: challenge.id });
      } catch (e) { setError(e instanceof Error ? e.message : "Unable to start MFA challenge."); }
    })();
  }, [searchParams]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");

    try {
      const result = await api.login({ email, password });
      if (result.mfaRequired) {
        const factors = await api.getMfaFactors();
        const factor = [...(factors.totp || []), ...(factors.phone || [])].find((item: any) => item.status === "verified");
        if (!factor) throw new Error("This account requires MFA, but no verified factor was found. Contact support.");
        const challenge = await api.challengeMfa(factor.id);
        setMfa({ factorId: factor.id, challengeId: challenge.id });
        return;
      }
      if (returnUrl) {
        router.push(returnUrl);
      } else {
        router.push("/");
      }
    } catch (e) {
      setError(authErrorMessage(e, "Unable to sign in. Please verify your credentials."));
    } finally {
      setLoading(false);
    }
  }

  async function verifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!mfa) return; setLoading(true); setError("");
    try { await api.verifyMfa(mfa.factorId, mfa.challengeId, mfaCode); router.replace(returnUrl || "/"); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to verify your code."); }
    finally { setLoading(false); }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      {returnUrl && (
        <div className="mb-6 rounded-lg bg-emerald-50 border border-emerald-200/80 p-4 text-xs text-emerald-900 shadow-sm flex items-start gap-3">
          <span className="text-emerald-700 text-base">ⓘ</span>
          <div>
            <strong className="font-semibold block mb-0.5">Reservation in Progress</strong>
            Please sign in to your StayEase account to finalize and confirm your room booking.
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-[3px] border border-stone-200/80 bg-white shadow-xl shadow-stone-200/50">
        <div className="bg-gradient-to-br from-[#1b3d36] to-[#2c5348] p-8 text-white text-center relative">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/10 backdrop-blur-sm border border-white/20 mb-3">
            <FigmaIcon name="bed" className="h-6 w-6 text-emerald-300" />
          </div>
          <span className="text-[11px] font-semibold tracking-widest uppercase text-emerald-300/90">
            Guest Experience
          </span>
          <h1 className="text-2xl font-bold tracking-tight mt-1 text-white">Welcome to StayEase</h1>
          <p className="mt-2 text-xs text-emerald-100/80 max-w-xs mx-auto">
            Access your bookings, saved boutique stays, and special retreat offers.
          </p>
        </div>

        {mfa ? <form onSubmit={verifyMfa} className="p-8 space-y-4">
          <h2 className="text-lg font-semibold text-stone-900">Two-step verification</h2>
          <p className="text-xs text-stone-600">Enter the current code from your authenticator app.</p>
          {error && <div role="alert" className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">{error}</div>}
          <input autoFocus required inputMode="numeric" pattern="[0-9]{6}" value={mfaCode} onChange={e => setMfaCode(e.target.value)} placeholder="6-digit code" className="h-11 w-full rounded-lg border border-stone-300 px-3 text-center tracking-[0.3em]" />
          <button disabled={loading} className="h-11 w-full rounded-lg bg-forest text-sm font-semibold text-white disabled:opacity-50">{loading ? "Verifying…" : "Verify and sign in"}</button>
        </form> : otpSent ? <form onSubmit={verifyEmailCode} className="p-8 space-y-4">
          <h2 className="text-lg font-semibold text-stone-900">Check your email</h2><p className="text-xs text-stone-600">Enter the six-digit code from your email to finish signing in. This flow uses a code, not an email link.</p>
          {error && <div role="alert" className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">{error}</div>}
          <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={emailCode} onChange={e => setEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit email code" className="h-11 w-full rounded-lg border border-stone-300 px-3" />
          <button disabled={loading} className="h-11 w-full rounded-lg bg-forest text-sm font-semibold text-white disabled:opacity-50">{loading ? "Verifying…" : "Verify email code"}</button>
          <button type="button" onClick={() => setOtpSent(false)} className="w-full text-xs text-stone-600 underline">Back to password sign in</button>
        </form> : <form onSubmit={handleSubmit} className="p-8 space-y-4">
          {error && (
            <div role="alert" className="rounded-lg bg-red-50 border border-red-200 p-3.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {emailMessage && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800">{emailMessage}</div>}

          <GoogleAuthButton
            mode="signin"
            returnUrl={returnUrl}
            disabled={loading}
            onError={setError}
          />

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-stone-200" />
            <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-stone-400">
              or continue with email
            </span>
            <div className="flex-grow border-t border-stone-200" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="w-full h-11 rounded-lg border border-stone-300 px-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-forest focus:outline-none focus:ring-1 focus:ring-forest transition-colors"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider">
                Password
              </label>
              <Link href="/auth/forgot-password" className="text-xs font-medium text-forest hover:underline">Forgot password?</Link>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 rounded-lg border border-stone-300 px-3.5 pr-10 text-sm text-stone-900 placeholder:text-stone-400 focus:border-forest focus:outline-none focus:ring-1 focus:ring-forest transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-3 text-stone-400 hover:text-stone-600 text-xs font-medium"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 mt-2 rounded-lg bg-forest hover:bg-[#385346] text-white text-sm font-semibold shadow-md transition-colors disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Sign In to StayEase"}
          </button>

          <button type="button" onClick={() => void sendMagicLink()} disabled={loading || !email}
            className="w-full h-10 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            Email me a one-time code
          </button>

          <div className="pt-4 border-t border-stone-100 text-center text-xs text-stone-600">
            Don&apos;t have an account yet?{" "}
            <Link
              href={returnUrl ? `/auth/register?returnUrl=${encodeURIComponent(returnUrl)}` : "/auth/register"}
              className="font-semibold text-forest hover:underline"
            >
              Create free guest account
            </Link>
          </div>
        </form>}
      </div>

      <div className="mt-8 text-center text-xs text-stone-500">
        Hotel staff or workspace manager?{" "}
        <Link href="/admin/login" className="font-medium text-stone-700 hover:text-forest underline">
          Administrator Console
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <>
      <SiteHeader />
      <main className="flex min-h-[calc(100svh-180px)] w-full items-center justify-center bg-[#f6f5f2] px-0 py-0">
        <Suspense fallback={<div className="text-center text-sm text-stone-500">Loading sign in…</div>}>
          <AuthSplitLayout><LoginForm /></AuthSplitLayout>
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
