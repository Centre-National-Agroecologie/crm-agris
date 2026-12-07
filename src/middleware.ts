import { defineMiddleware } from "astro:middleware";
import { SESSION_COOKIE, validateSession } from "@/lib/auth";

/**
 * Routes accessibles sans session : le MCP a sa propre authentification par jeton, et les points d'entrée OAuth
 * sont appelés par Claude lui-même (/oauth/authorize, lui, exige la session : c'est l'utilisateur qui autorise).
 */
const PUBLIC = [
  /^\/login$/,
  /^\/auth\//,
  /^\/mcp$/,
  /^\/\.well-known\//,
  /^\/oauth\/(register|token|revoke)$/,
  /^\/api\/health$/,
  /^\/_astro\//,
  /^\/favicon/,
];

export const onRequest = defineMiddleware(async (context, next) => {
  const token = context.cookies.get(SESSION_COOKIE)?.value;
  context.locals.user = token ? await validateSession(token) : null;

  const { pathname } = context.url;
  if (!context.locals.user && !PUBLIC.some((re) => re.test(pathname))) {
    if (pathname.startsWith("/api/")) return Response.json({ error: "Non authentifié" }, { status: 401 });
    return context.redirect(`/login?next=${encodeURIComponent(pathname + context.url.search)}`);
  }
  return next();
});
