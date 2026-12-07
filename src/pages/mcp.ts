import type { APIRoute } from "astro";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer, userFromApiToken } from "@/lib/mcp";
import { CORS, appUrl } from "@/lib/oauth";

/** Point d'entrée MCP (HTTP streamable, sans état) */
export const ALL: APIRoute = async ({ request, url }) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET, POST, DELETE, OPTIONS" } });
  const user = await userFromApiToken(request.headers.get("authorization"));
  if (!user) {
    // Le client MCP découvre ici le serveur d'autorisation et lance la connexion OAuth (RFC 9728)
    const metadata = `${appUrl(url.origin)}/.well-known/oauth-protected-resource/mcp`;
    return Response.json(
      { error: "invalid_token", error_description: "Connexion requise : ajoutez ce serveur comme connecteur dans Claude, ou créez un jeton sur /compte" },
      { status: 401, headers: { ...CORS, "www-authenticate": `Bearer resource_metadata="${metadata}"`, "access-control-expose-headers": "www-authenticate" } },
    );
  }
  const server = buildMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
};
