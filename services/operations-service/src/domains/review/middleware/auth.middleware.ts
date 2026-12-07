import type { NextFunction, Request, Response } from "express";
import axios from "axios";

export type ReviewUser = { id: string; email: string; role: string; hotelId?: string };
export type ReviewRequest = Request & { user?: ReviewUser | any };

export async function reviewAuth(req: Request, res: Response, next: NextFunction) {
  const reviewReq = req as ReviewRequest;
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ message: "Authentication required" });
  try {
    const response = await axios.post(
      `${(process.env.AUTH_SERVICE_URL || "http://localhost:8001").replace(/\/$/, "")}/internal/auth/validate`,
      { token },
      { timeout: 4000 }
    );
    if (!response.data?.valid || !response.data?.user?.id) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    reviewReq.user = response.data.user;
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired token" });
  }
}
