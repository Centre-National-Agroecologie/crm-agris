import type { APIRoute } from "astro";
import { errorResponse } from "@/lib/http";
import { getProject, updateProject } from "@/lib/projects";

export const GET: APIRoute = async ({ params }) => {
  const p = await getProject(Number(params.id));
  return p ? Response.json(p) : Response.json({ error: "Projet introuvable" }, { status: 404 });
};

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note, ...fields } = await request.json();
    return Response.json(await updateProject(Number(params.id), fields, { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};
