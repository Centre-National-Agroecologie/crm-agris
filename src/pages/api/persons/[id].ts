import type { APIRoute } from "astro";
import { deletePerson } from "@/lib/delete";
import { errorResponse } from "@/lib/http";
import { getPerson, updatePerson } from "@/lib/persons";

export const GET: APIRoute = async ({ params }) => {
  const p = await getPerson(Number(params.id));
  return p ? Response.json(p) : Response.json({ error: "Personne introuvable" }, { status: 404 });
};

/** Modification partielle d'une personne : mêmes champs que l'outil MCP update_person */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note, ...fields } = await request.json();
    return Response.json(await updatePerson(Number(params.id), fields, { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};

/** Suppression définitive (confirmée dans l'interface) ; `note` facultative : motif noté sur les fiches liées */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note } = await request.json().catch(() => ({}));
    return Response.json(await deletePerson(Number(params.id), { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};
