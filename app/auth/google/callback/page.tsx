"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api-client";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { AuthSplitLayout } from "@/app/auth/auth-split-layout";

function GoogleCallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const handledRef = useRef(false);

  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");
  const [message, setMessage] = useState("Verifying your Google credentials and creating your StayEase session…");
  const [subtext, setSubtext] = useState("Validating PKCE state and OpenID Connect ID token");

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const oauthError = searchParams.get("error");
    const oauthErrorDesc = searchParams.get("error_description");
    const code = searchParams.get("code");
    const state = searchParams.get("state");

    if (oauthError) {
      setStatus("error");
      setMessage(
        oauthError === "access_denied"
          ? "Google sign-in was cancelled before granting permission."
          : oauthErrorDesc || `Google authentication failed (${oauthError}).`,
      );
      setSubtext("You can try again or sign in with your StayEase email and password.");
      return;
    }

    if (!code || !state) {
      setStatus("error");
      setMessage("Missing Google authorization code or security state parameter.");
      setSubtext("Please start Google sign-in again from the login page.");
      return;
    }

    async function completeAuth() {
      try {
        const result = await api.completeGoogleAuth(code!, state!);
        setStatus("success");
        setMessage(
          result.isNewUser
            ? `Welcome to StayEase, ${result.user.name}!`
            : `Welcome back, ${result.user.name}!`,
        );
        setSubtext("Your StayEase guest account is verified. Redirecting you now…");

        const destination =
          result.returnUrl && result.returnUrl.startsWith("/") && !result.returnUrl.startsWith("//")
            ? result.returnUrl
            : "/";

        window.setTimeout(() => {
          router.replace(destination);
          router.refresh();
        }, 700);
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Could not complete Google authentication.");
        setSubtext("Your security token may have expired. Please try signing in again.");
      }
    }

    void completeAuth();
  }, [router, searchParams]);

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="overflow-hidden rounded-[3px] border border-stone-200/80 bg-white p-8 text-center shadow-xl shadow-stone-200/50">
        {status === "verifying" && (
          <>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-mint">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-forest border-r-transparent" />
            </div>
            <h1 className="mt-5 text-xl font-bold text-charcoal">Signing you in with Google</h1>
            <p className="mt-2 text-xs leading-relaxed text-stone-600">{message}</p>
            <p className="mt-4 inline-block rounded-full bg-stone-100 px-3 py-1 text-[10px] font-medium text-stone-500">
              {subtext}
            </p>
          </>
        )}

        {status === "success" && (
          <>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
              ✓
            </div>
            <h1 className="mt-5 text-xl font-bold text-charcoal">{message}</h1>
            <p className="mt-2 text-xs leading-relaxed text-stone-600">{subtext}</p>
          </>
        )}

        {status === "error" && (
          <>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-xl font-bold text-rose-700">
              !
            </div>
            <h1 className="mt-5 text-xl font-bold text-charcoal">Google Sign-In Incomplete</h1>
            <p className="mt-2 text-xs leading-relaxed text-rose-700">{message}</p>
            <p className="mt-2 text-[11px] text-stone-500">{subtext}</p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href="/auth/login"
                className="rounded-lg bg-forest px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#385346]"
              >
                Back to Sign In
              </Link>
              <Link
                href="/"
                className="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50"
              >
                Explore Stays
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function GoogleCallbackPage() {
  return (
    <>
      <SiteHeader />
      <main className="flex min-h-[calc(100svh-180px)] w-full items-center justify-center bg-[#f6f5f2] px-0 py-0">
        <Suspense fallback={<div className="text-center text-sm text-stone-500">Completing Google Sign-In…</div>}>
          <AuthSplitLayout>
            <GoogleCallbackHandler />
          </AuthSplitLayout>
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}
