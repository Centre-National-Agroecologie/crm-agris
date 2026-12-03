import type { APIRoute } from "astro";
import { errorResponse } from "@/lib/http";
import { createProject, searchProjects } from "@/lib/projects";

export const GET: APIRoute = async ({ url }) => Response.json(await searchProjects(url.searchParams.get("q") ?? "", Math.min(Number(url.searchParams.get("limit") ?? 50), 500)));

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    return Response.json(await createProject(await request.json(), { authorId: locals.user!.id }), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
};
