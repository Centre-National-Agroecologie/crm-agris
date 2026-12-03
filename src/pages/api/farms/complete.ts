import type { APIRoute } from "astro";
import { completeFarms, listFarmsToComplete } from "@/lib/complete";
import { errorResponse, searchParamsToObject } from "@/lib/http";
import { ARRAY_PARAMS } from "./index";

/** Fermes à compléter (mêmes filtres que /api/farms, dont missing et missingAny) */
export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await listFarmsToComplete(searchParamsToObject(url.searchParams, ARRAY_PARAMS)));
  } catch (e) {
    return errorResponse(e);
  }
};

/** Enregistrement groupé du tableau de saisie */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    return Response.json(await completeFarms(await request.json(), { authorId: locals.user!.id }));
  } catch (e) {
    return errorResponse(e);
  }
};
