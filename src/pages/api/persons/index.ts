import type { APIRoute } from "astro";
import { asc, like, or } from "drizzle-orm";
import { db } from "@/db";
import { persons } from "@/db/schema";
import { errorResponse } from "@/lib/http";
import { createPerson } from "@/lib/persons";

/** Autocomplétion de personnes (agriculteurs et conseillers) */
export const GET: APIRoute = async ({ url }) => {
  const q = `%${url.searchParams.get("q") ?? ""}%`;
  const rows = await db
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName, email: persons.email, phone: persons.phone, isAdvisor: persons.isAdvisor, isFarmer: persons.isFarmer })
    .from(persons)
    .where(or(like(persons.lastName, q), like(persons.firstName, q), like(persons.email, q)))
    .orderBy(asc(persons.lastName))
    .limit(20);
  return Response.json(rows);
};

/** Création d'une personne (typiquement un conseiller) : mêmes champs que l'outil MCP create_person */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    return Response.json(await createPerson(await request.json(), { authorId: locals.user!.id }), { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
};
