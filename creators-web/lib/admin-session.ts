import "server-only";
import { cookies } from "next/headers";
import { ADMIN_SESSION_COOKIE, verifyAdminSession, type AdminSessionPayload } from "./admin-jwt";

export async function getAdminSession(): Promise<AdminSessionPayload | null> {
  const store = await cookies();
  const raw = store.get(ADMIN_SESSION_COOKIE)?.value;
  if (!raw) return null;
  try {
    return verifyAdminSession(raw);
  } catch {
    return null;
  }
}

/**
 * Returns the admin session or throws. Call this first in every admin server
 * action: the admin layout's redirect only protects pages, while actions can be
 * invoked directly with a POST.
 */
export async function requireAdminSession(): Promise<AdminSessionPayload> {
  const session = await getAdminSession();
  if (!session) throw new Error("Not authenticated");
  return session;
}
