import type { APIRoute } from "astro";
import { CORS, appUrl } from "@/lib/oauth";
import { authorizationServerMetadata } from "@/lib/oauth-rules";

/** Métadonnées du serveur d'autorisation (RFC 8414) */
export const GET: APIRoute = ({ url }) => Response.json(authorizationServerMetadata(appUrl(url.origin)), { headers: CORS });
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });
