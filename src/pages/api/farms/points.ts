import type { APIRoute } from "astro";
import { farmPoints } from "@/lib/farms";
import { errorResponse, searchParamsToObject } from "@/lib/http";
import { ARRAY_PARAMS } from "./index";

/** Points de toutes les fermes correspondant aux critères (mêmes filtres que /api/farms), pour la carte */
export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await farmPoints(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};
