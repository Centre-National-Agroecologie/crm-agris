import type { APIRoute } from "astro";
import { errorResponse } from "@/lib/http";
import { createHubspotContact, HubspotError, hubspotMatches, syncWithHubspot } from "@/lib/hubspot";
import { hubspotActionSchema } from "@/lib/hubspot-rules";

const hubspotError = (e: unknown) => (e instanceof HubspotError ? Response.json({ error: e.message }, { status: 502 }) : errorResponse(e));

/** Contacts HubSpot proposés pour la personne (même nom et prénom, ou même email), comparés à la fiche */
export const GET: APIRoute = async ({ params }) => {
  try {
    return Response.json(await hubspotMatches(Number(params.id)));
  } catch (e) {
    return hubspotError(e);
  }
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  try {
    const input = hubspotActionSchema.parse(await request.json());
    const ctx = { authorId: locals.user!.id };
    if ("create" in input) return Response.json(await createHubspotContact(Number(params.id), ctx));
    return Response.json(await syncWithHubspot(Number(params.id), input, ctx));
  } catch (e) {
    return hubspotError(e);
  }
};
