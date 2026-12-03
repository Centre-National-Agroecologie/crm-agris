import type { APIRoute } from "astro";
import { SESSION_COOKIE, createSession, google, upsertUserFromIdToken } from "@/lib/auth";

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const verifier = cookies.get("oauth_verifier")?.value;
  if (!code || !state || !verifier || state !== cookies.get("oauth_state")?.value) {
    return new Response("Requête de connexion invalide, veuillez réessayer.", { status: 400 });
  }
  try {
    const tokens = await google().validateAuthorizationCode(code, verifier);
    const user = await upsertUserFromIdToken(tokens.idToken());
    const session = await createSession(user.id);
    cookies.set(SESSION_COOKIE, session.token, { path: "/", httpOnly: true, secure: true, sameSite: "lax", expires: session.expiresAt });
  } catch (e) {
    return redirect(`/login?error=${encodeURIComponent((e as Error).message)}`);
  }
  const next = cookies.get("oauth_next")?.value ?? "/";
  for (const c of ["oauth_state", "oauth_verifier", "oauth_next"]) cookies.delete(c, { path: "/" });
  // N'accepte que des chemins internes
  return redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
};
