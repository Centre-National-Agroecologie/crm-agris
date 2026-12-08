import type { APIRoute } from "astro";
import { z } from "zod";
import { errorResponse } from "@/lib/http";
import { createHubspotContact, HubspotError, hubspotMatches, syncWithHubspot } from "@/lib/hubspot";
import { HUBSPOT_FIELD_NAMES, HUBSPOT_PROPERTIES } from "@/lib/hubspot-rules";

const hubspotError = (e: unknown) => (e instanceof HubspotError ? Response.json({ error: e.message }, { status: 502 }) : errorResponse(e));

/** Contacts HubSpot proposés pour la personne (même nom et prénom, ou même email), comparés à la fiche */
export const GET: APIRoute = async ({ params }) => {
  try {
    return Response.json(await hubspotMatches(Number(params.id)));
  } catch (e) {
    return hubspotError(e);
  }
};

const source = z.enum(HUBSPOT_PROPERTIES);
const field = z.enum(HUBSPOT_FIELD_NAMES as [(typeof HUBSPOT_FIELD_NAMES)[number], ...typeof HUBSPOT_FIELD_NAMES]);

const body = z.union([
  /** Création du contact HubSpot à partir de la fiche */
  z.object({ create: z.literal(true) }),
  /** Rapprochement choisi par l'utilisateur : reprise de valeurs HubSpot et/ou mise à jour du contact HubSpot */
  z.object({
    contactId: z.string().min(1),
    pull: z.record(field, source).optional(),
    push: z.array(field).optional(),
  }),
]);

export const POST: APIRoute = async ({ params, request, locals }) => {
  try {
    const input = body.parse(await request.json());
    const ctx = { authorId: locals.user!.id };
    if ("create" in input) return Response.json(await createHubspotContact(Number(params.id), ctx));
    return Response.json(await syncWithHubspot(Number(params.id), input, ctx));
  } catch (e) {
    return hubspotError(e);
  }
};
