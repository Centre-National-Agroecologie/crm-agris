import type { APIRoute } from "astro";
import { CORS, appUrl } from "@/lib/oauth";
import { protectedResourceMetadata } from "@/lib/oauth-rules";

/** Métadonnées de la ressource /mcp (RFC 9728), aussi sous /.well-known/oauth-protected-resource/mcp */
export const GET: APIRoute = ({ url }) => Response.json(protectedResourceMetadata(appUrl(url.origin)), { headers: CORS });
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });
