import type { APIRoute } from "astro";
import { advisorFacets } from "@/lib/advisors";
import { errorResponse, searchParamsToObject } from "@/lib/http";
import { ARRAY_PARAMS } from "./index";

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await advisorFacets(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};
