import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/auth";

/** Création (POST form `name`) et révocation (POST form `revoke=<id>`) des jetons MCP */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const form = await request.formData();
  const userId = locals.user!.id;
  const revoke = Number(form.get("revoke"));
  if (revoke) {
    await db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.id, revoke), eq(apiTokens.userId, userId)));
    return redirect("/compte", 303);
  }
  const token = `agris_${randomToken()}`;
  await db.insert(apiTokens).values({ userId, name: String(form.get("name") || "Claude"), tokenHash: await sha256(token) });
  // Le jeton n'est affiché qu'une fois ; il transite par un cookie court et n'est jamais stocké en clair
  return new Response(null, {
    status: 303,
    headers: { location: "/compte", "set-cookie": `new_token=${token}; Path=/compte; HttpOnly; Secure; SameSite=Lax; Max-Age=60` },
  });
};
