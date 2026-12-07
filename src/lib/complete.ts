/**
 * Page « À compléter » : liste des fermes auxquelles il manque des informations (ou à vérifier),
 * puis enregistrement groupé de tout ce qui a été saisi dans le tableau (un seul bouton Enregistrer).
 * Chaque fiche modifiée passe par updateFarm / updatePerson : l'historique est donc tenu.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { farmContacts, farms, persons } from "@/db/schema";
import { farmSearchSchema, farmUpdateSchema, personInput, searchFarms, updateFarm, upsertPerson, type FarmSearch } from "./farms";
import { linkPersonToFarm, updatePerson } from "./persons";

type Ctx = { authorId: number | null; origin?: string };

/** Fermes à compléter, avec les champs utiles à la saisie et leurs contacts (pour y mettre téléphone/email) */
export async function listFarmsToComplete(input: FarmSearch) {
  const f = farmSearchSchema.parse(input);
  const page = await searchFarms(f);
  const ids = page.items.map((i) => i.id);
  if (!ids.length) return { ...page, items: [] };
  const [rows, contacts] = await Promise.all([
    db
      .select({
        id: farms.id,
        name: farms.name,
        address: farms.address,
        postalCode: farms.postalCode,
        city: farms.city,
        department: farms.department,
        country: farms.country,
        lat: farms.lat,
        lng: farms.lng,
        phone: farms.phone,
        email: farms.email,
        description: farms.description,
        reviewNote: farms.reviewNote,
      })
      .from(farms)
      .where(inArray(farms.id, ids))
      .orderBy(asc(farms.name)),
    db
      .select({ farmId: farmContacts.farmId, isPrimary: farmContacts.isPrimary, id: persons.id, firstName: persons.firstName, lastName: persons.lastName, phone: persons.phone, email: persons.email })
      .from(farmContacts)
      .innerJoin(persons, eq(persons.id, farmContacts.personId))
      .where(inArray(farmContacts.farmId, ids)),
  ]);
  const items = rows.map((r) => ({
    ...r,
    contacts: contacts
      .filter((c) => c.farmId === r.id)
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map(({ farmId: _, isPrimary: __, ...c }) => c),
  }));
  return { items, total: page.total, nextOffset: page.nextOffset };
}

export const completeSchema = z.object({
  rows: z.array(
    z.object({
      farmId: z.number().int(),
      /** Champs de la ferme (adresse géocodée, coordonnées, description, reviewNote vide = vérifiée) */
      farm: farmUpdateSchema.pick({ address: true, postalCode: true, city: true, inseeCode: true, lat: true, lng: true, phone: true, email: true, description: true, reviewNote: true }).optional(),
      /** Coordonnées complétées sur des contacts existants */
      contacts: z.array(z.object({ id: z.number().int(), phone: z.string().optional(), email: z.string().optional() })).default([]),
      /** Nouveau contact (créé, ou retrouvé s'il existe déjà) */
      newContact: personInput.omit({ id: true }).optional(),
    }),
  ),
});

/** Enregistre toutes les lignes ; une erreur sur une ferme n'empêche pas d'enregistrer les autres */
export async function completeFarms(input: z.input<typeof completeSchema>, ctx: Ctx) {
  const { rows } = completeSchema.parse(input);
  const note = "Complété depuis la page « À compléter »";
  const errors: { farmId: number; message: string }[] = [];
  let saved = 0;
  for (const row of rows) {
    try {
      if (row.farm && Object.keys(row.farm).length) await updateFarm(row.farmId, row.farm, { ...ctx, note });
      for (const { id, ...values } of row.contacts) {
        if (Object.values(values).some((v) => v)) await updatePerson(id, values, { ...ctx, note });
      }
      if (row.newContact) {
        const personId = await upsertPerson(db, row.newContact, ctx.authorId);
        await linkPersonToFarm({ personId, farmId: row.farmId, as: "contact" }, ctx);
      }
      saved++;
    } catch (e) {
      errors.push({ farmId: row.farmId, message: (e as Error).message });
    }
  }
  return { saved, errors };
}
