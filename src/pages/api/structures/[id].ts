import type { APIRoute } from "astro";
import { errorResponse } from "@/lib/http";
import { getStructure, updateStructure } from "@/lib/structures";

export const GET: APIRoute = async ({ params }) => {
  const s = await getStructure(Number(params.id));
  return s ? Response.json(s) : Response.json({ error: "Structure introuvable" }, { status: 404 });
};

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note, ...fields } = await request.json();
    return Response.json(await updateStructure(Number(params.id), fields, { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};
