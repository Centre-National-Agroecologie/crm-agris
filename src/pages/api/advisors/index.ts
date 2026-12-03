import type { APIRoute } from "astro";
import { searchAdvisors } from "@/lib/advisors";
import { errorResponse, searchParamsToObject } from "@/lib/http";

export const ARRAY_PARAMS = ["tagIds", "structureIds", "departments", "farmTagIds"];

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await searchAdvisors(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};
