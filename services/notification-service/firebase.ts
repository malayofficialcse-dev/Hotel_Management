"use client";

import { getApp, getApps, initializeApp } from "firebase/app";

function getFirebaseApp() {
  const firebaseConfig = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  const missing = Object.entries(firebaseConfig).filter(([, value]) => !value).map(([key]) => key);
  if (missing.length) throw new Error(`Firebase web config is incomplete: ${missing.join(", ")}.`);
  return getApps().length ? getApp() : initializeApp(firebaseConfig as { [key: string]: string });
}

/** Ask for browser permission and return this browser's FCM registration token. */
export async function enablePushNotifications(): Promise<string> {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("Push notifications are not supported by this browser.");
  }
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
  if (!vapidKey) throw new Error("NEXT_PUBLIC_FIREBASE_VAPID_KEY is not configured.");

  const app = getFirebaseApp();
  const { isSupported, getMessaging, getToken } = await import("firebase/messaging");
  if (!(await isSupported())) throw new Error("Firebase messaging is not supported in this browser.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");

  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Firebase did not return a registration token.");
  return token;
}

/** Subscribe to messages delivered while this page is open. */
export async function listenForForegroundMessages(
  callback: (message: { title?: string; body?: string; data?: Record<string, string> }) => void,
): Promise<() => void> {
  const { isSupported, getMessaging, onMessage } = await import("firebase/messaging");
  if (!(await isSupported())) return () => undefined;
  return onMessage(getMessaging(getFirebaseApp()), (payload) => {
    callback({ title: payload.notification?.title, body: payload.notification?.body, data: payload.data });
  });
}
