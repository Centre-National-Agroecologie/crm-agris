import type { APIRoute } from "astro";
import { createFarm, searchFarms } from "@/lib/farms";
import { errorResponse, searchParamsToObject } from "@/lib/http";

export const ARRAY_PARAMS = ["tagIds", "departments", "countries", "missing", "projectIds", "linkKinds"];

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await searchFarms(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const id = await createFarm(await request.json(), { authorId: locals.user!.id });
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
};
