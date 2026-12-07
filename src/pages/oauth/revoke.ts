import type { APIRoute } from "astro";
import { CORS, readParams, revokeToken } from "@/lib/oauth";

/** Révocation d'un jeton (RFC 7009) : répond toujours 200 */
export const POST: APIRoute = async ({ request }) => {
  await revokeToken((await readParams(request)).token);
  return new Response(null, { status: 200, headers: CORS });
};
export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });
