import "server-only";

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging, type Message } from "firebase-admin/messaging";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

function getAdminApp() {
  const existing = getApps()[0];
  if (existing) return existing;

  const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
    ?? resolve(process.cwd(), "services/notification-service/secrets/firebase-service-account.json");
  let serviceAccount: ServiceAccount;
  try {
    serviceAccount = JSON.parse(readFileSync(keyPath, "utf8")) as ServiceAccount;
  } catch {
    throw new Error("Firebase service-account JSON could not be loaded. Check FIREBASE_SERVICE_ACCOUNT_PATH.");
  }
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("Firebase service-account JSON is missing required fields.");
  }
  const expectedProject = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "stayease-a7a41";
  if (serviceAccount.project_id !== expectedProject) {
    throw new Error(`Firebase service-account project mismatch: expected ${expectedProject}.`);
  }

  return initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id });
}

/** Send a push to a token already obtained by the web client. Call only from trusted server code. */
export async function sendPushNotification(input: {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}) {
  if (!input.token.trim()) throw new Error("A Firebase registration token is required.");
  const message: Message = {
    token: input.token,
    notification: { title: input.title, body: input.body },
    data: input.data,
    webpush: { fcmOptions: { link: new URL("/bookings", process.env.FRONTEND_URL ?? "http://localhost:3000").toString() } },
  };
  return getMessaging(getAdminApp()).send(message);
}
