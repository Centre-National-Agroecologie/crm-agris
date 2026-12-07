import type { APIRoute } from "astro";
import { personFacets } from "@/lib/person-search";
import { errorResponse, searchParamsToObject } from "@/lib/http";
import { ARRAY_PARAMS } from "./index";

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await personFacets(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};
