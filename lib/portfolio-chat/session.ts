import "server-only";
import { randomUUID } from "node:crypto";

export const defaultSessionCookie = "portfolio_ai_session";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
export function existingAnalyticsSessionId(request: Request, cookieName = defaultSessionCookie) {
  const existing = request.headers.get("cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  return existing && uuid.test(existing) ? existing : null;
}

export function analyticsSession(request: Request, cookieName = defaultSessionCookie) {
  const existing = existingAnalyticsSessionId(request, cookieName);
  if (existing) return { id: existing, setCookie: null };
  const id = randomUUID();
  const setCookie = `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
  return { id, setCookie };
}

export { validPublicOrigin } from "./origin";
