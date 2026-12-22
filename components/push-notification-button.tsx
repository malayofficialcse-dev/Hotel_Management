"use client";

import { useState } from "react";
import { enablePushNotifications } from "@/services/notification-service/firebase";

export function PushNotificationButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      await enablePushNotifications();
      setMessage("Notifications are enabled on this browser.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-line px-4 py-3">
      <button type="button" disabled={busy || (typeof Notification !== "undefined" && Notification.permission === "denied")} onClick={() => void enable()} className="rounded-md bg-forest px-3 py-2 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {busy ? "Enabling…" : "Enable browser notifications"}
      </button>
      {message && <p role="status" className="mt-2 text-[10px] text-muted">{message}</p>}
    </div>
  );
}
