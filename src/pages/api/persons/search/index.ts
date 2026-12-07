import type { APIRoute } from "astro";
import { searchPersons } from "@/lib/person-search";
import { errorResponse, searchParamsToObject } from "@/lib/http";

export const ARRAY_PARAMS = ["roles", "tagIds", "structureIds", "departments", "countries", "farmTagIds"];

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await searchPersons(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};
