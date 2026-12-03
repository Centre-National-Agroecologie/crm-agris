import type { APIRoute } from "astro";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer, userFromApiToken } from "@/lib/mcp";

/** Point d'entrée MCP (HTTP streamable, sans état) */
export const ALL: APIRoute = async ({ request }) => {
  const user = await userFromApiToken(request.headers.get("authorization"));
  if (!user) {
    return Response.json({ error: "Jeton d'API manquant ou invalide (créez-en un sur /compte)" }, { status: 401 });
  }
  const server = buildMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
};
