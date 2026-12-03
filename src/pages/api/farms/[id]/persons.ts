import type { APIRoute } from "astro";
import { z } from "zod";
import { db } from "@/db";
import { personInput, upsertPerson } from "@/lib/farms";
import { errorResponse } from "@/lib/http";
import { linkPersonToFarm, unlinkPersonFromFarm } from "@/lib/persons";

const linkSchema = z.object({
  as: z.enum(["contact", "advisor"]),
  /** Personne existante (id) ou nouvelle (nom, prénom, téléphone, email) */
  person: personInput,
  role: z.string().optional(),
});

/** Ajoute un contact ou un conseiller à la ferme (la personne est créée si besoin) */
export const POST: APIRoute = async ({ params, request, locals }) => {
  try {
    const data = linkSchema.parse(await request.json());
    const ctx = { authorId: locals.user!.id };
    const personId = await upsertPerson(db, { ...data.person, isAdvisor: data.as === "advisor" }, ctx.authorId);
    await linkPersonToFarm({ personId, farmId: Number(params.id), as: data.as, role: data.role }, ctx);
    return Response.json({ personId }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
};

/** Retire le lien (?personId=…&as=contact|advisor) */
export const DELETE: APIRoute = async ({ params, url, locals }) => {
  try {
    const { personId, as } = z.object({ personId: z.coerce.number().int(), as: z.enum(["contact", "advisor"]) }).parse(Object.fromEntries(url.searchParams));
    await unlinkPersonFromFarm({ personId, farmId: Number(params.id), as }, { authorId: locals.user!.id });
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
};
