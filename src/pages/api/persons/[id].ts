import type { APIRoute } from "astro";
import { errorResponse } from "@/lib/http";
import { updatePerson } from "@/lib/persons";

/** Modification partielle d'une personne : mêmes champs que l'outil MCP update_person */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    const { note, ...fields } = await request.json();
    return Response.json(await updatePerson(Number(params.id), fields, { authorId: locals.user!.id, note }));
  } catch (e) {
    return errorResponse(e);
  }
};
