import type { APIRoute } from "astro";
import { SESSION_COOKIE, invalidateSession } from "@/lib/auth";

export const POST: APIRoute = async ({ cookies, redirect }) => {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) await invalidateSession(token);
  cookies.delete(SESSION_COOKIE, { path: "/" });
  return redirect("/login");
};
