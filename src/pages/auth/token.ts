import type { APIRoute } from "astro";
import { SESSION_COOKIE, consumeLoginToken, createSession } from "@/lib/auth";

/** Connexion par lien à usage unique créé en ligne de commande (scripts/login-link.ts) */
export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const userId = await consumeLoginToken(url.searchParams.get("token") ?? "");
  if (!userId) return redirect(`/login?error=${encodeURIComponent("Lien de connexion invalide, expiré ou déjà utilisé.")}`);
  const session = await createSession(userId);
  cookies.set(SESSION_COOKIE, session.token, { path: "/", httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", expires: session.expiresAt });
  const next = url.searchParams.get("next") ?? "/";
  // N'accepte que des chemins internes
  return redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
};
