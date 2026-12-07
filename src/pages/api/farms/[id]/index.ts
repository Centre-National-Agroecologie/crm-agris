import type { APIRoute } from "astro";
import { deleteFarm } from "@/lib/delete";
import { getFarm, updateFarm } from "@/lib/farms";
import { errorResponse } from "@/lib/http";

/** Fiche complète (rechargée par l'éditeur après chaque modification) */
export const GET: APIRoute = async ({ params }) => {
  const farm = await getFarm(Number(params.id));
  return farm ? Response.json(farm) : Response.json({ error: "Ferme introuvable" }, { status: 404 });
};

/** Modification partielle : mêmes champs que l'outil MCP update_farm, plus `note` pour l'historique */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note, ...fields } = await request.json();
    return Response.json(await updateFarm(Number(params.id), fields, { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};

/** Suppression définitive (confirmée dans l'interface) ; `note` facultative : motif noté sur les fiches liées */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note } = await request.json().catch(() => ({}));
    return Response.json(await deleteFarm(Number(params.id), { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};
