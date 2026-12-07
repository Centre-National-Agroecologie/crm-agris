import type { APIRoute } from "astro";
import { CORS, OAuthError, exchangeCode, readParams, refreshTokens } from "@/lib/oauth";

/** Point d'échange des jetons : code d'autorisation (PKCE) ou jeton de renouvellement */
export const POST: APIRoute = async ({ request }) => {
  const headers = { ...CORS, "cache-control": "no-store" };
  try {
    const p = await readParams(request);
    if (p.grant_type === "authorization_code") {
      return Response.json(await exchangeCode({ code: p.code, clientId: p.client_id, redirectUri: p.redirect_uri, codeVerifier: p.code_verifier }), { headers });
    }
    if (p.grant_type === "refresh_token") {
      return Response.json(await refreshTokens({ refreshToken: p.refresh_token, clientId: p.client_id }), { headers });
    }
    throw new OAuthError("unsupported_grant_type", "grant_type doit être authorization_code ou refresh_token");
  } catch (e) {
    if (e instanceof OAuthError) return e.toResponse(headers);
    throw e;
  }
};
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });
