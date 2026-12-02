"use client";

import { useState } from "react";
import { api } from "@/lib/api-client";

interface GoogleAuthButtonProps {
  mode: "signin" | "signup";
  returnUrl?: string | null;
  disabled?: boolean;
  onError?: (message: string) => void;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function GoogleAuthButton({ mode, returnUrl, disabled, onError }: GoogleAuthButtonProps) {
  const [loading, setLoading] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ redirectUri: string; message: string } | null>(null);

  async function handleGoogleClick() {
    if (loading || disabled) return;
    setLoading(true);
    setConfigNotice(null);
    onError?.("");

    try {
      const res = await api.getGoogleAuthUrl(returnUrl || undefined);
      if (res.configured && res.authUrl) {
        window.location.assign(res.authUrl);
        return;
      }
      setConfigNotice({
        redirectUri: res.redirectUri || "http://localhost:3000/auth/google/callback",
        message:
          res.message ||
          "Google OAuth credentials are not configured yet on the auth service.",
      });
      setLoading(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to initialize Google authentication. Make sure the auth service is running.";
      onError?.(message);
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => void handleGoogleClick()}
        disabled={loading || disabled}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 shadow-xs transition-all hover:border-stone-400 hover:bg-stone-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <GoogleIcon />
        <span>
          {loading
            ? "Connecting to Google…"
            : mode === "signup"
              ? "Sign up with Google"
              : "Continue with Google"}
        </span>
      </button>

      {configNotice && (
        <div
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50/90 p-3.5 text-[11px] leading-relaxed text-amber-950"
        >
          <p className="font-semibold text-amber-900">Google OAuth setup required</p>
          <p className="mt-1">{configNotice.message}</p>
          <div className="mt-2 rounded border border-amber-200/80 bg-white/80 px-2.5 py-2 font-mono text-[10px] text-stone-700">
            <div>GOOGLE_CLIENT_ID=...</div>
            <div>GOOGLE_CLIENT_SECRET=...</div>
            <div>GOOGLE_REDIRECT_URI={configNotice.redirectUri}</div>
          </div>
        </div>
      )}
    </div>
  );
}
