import type { APIRoute } from "astro";
import { CORS, OAuthError, registerClient } from "@/lib/oauth";

/** Enregistrement dynamique d'un client (RFC 7591) : Claude s'inscrit seul, l'accès reste soumis à l'accord de l'utilisateur */
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json().catch(() => ({}));
    const client = await registerClient(body);
    return Response.json(
      { ...client, client_id_issued_at: Math.floor(Date.now() / 1000), grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
      { status: 201, headers: CORS },
    );
  } catch (e) {
    if (e instanceof OAuthError) return e.toResponse(CORS);
    throw e;
  }
};
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });
