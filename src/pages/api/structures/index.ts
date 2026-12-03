import type { APIRoute } from "astro";
import { structureTypes } from "@/db/schema";
import { errorResponse } from "@/lib/http";
import { createStructure, searchStructures } from "@/lib/structures";

export const GET: APIRoute = async ({ url }) => {
  const type = url.searchParams.get("type") as (typeof structureTypes)[number] | null;
  const limit = Number(url.searchParams.get("limit") ?? 20);
  return Response.json(await searchStructures(url.searchParams.get("q") ?? "", Math.min(limit, 500), type && structureTypes.includes(type) ? type : undefined));
};

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    return Response.json(await createStructure(await request.json(), { authorId: locals.user!.id }), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
};
