/**
 * Recherche plein texte commune aux fiches (fermes, personnes) : correspondance dans l'historique des interactions,
 * et extrait expliquant pourquoi un résultat sort quand le texte trouvé n'est pas affiché dans la liste
 * (description, notes, particularités, historique).
 */
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { db } from "@/db";
import { historyEvents, historySubjects, type historySubjectTypes } from "@/db/schema";
import { excerptAround } from "./normalize";

type SubjectType = (typeof historySubjectTypes)[number];

/** Raison de la correspondance, affichée sous le résultat */
export type SearchMatch = { source: string; text: string };

/** Sous-requête : fiches dont l'historique (notes, comptes rendus, commentaires d'import) contient `term` (motif LIKE) */
export function historyMatch(subjectType: SubjectType, term: string) {
  return db
    .select({ id: historySubjects.subjectId })
    .from(historySubjects)
    .innerJoin(historyEvents, eq(historyEvents.id, historySubjects.eventId))
    .where(and(eq(historySubjects.subjectType, subjectType), like(historyEvents.text, term)));
}

/** Le terme apparaît-il dans l'un de ces textes (casse et accents ignorés) ? */
export const containsTerm = (texts: (string | null | undefined)[], q: string) => texts.some((t) => excerptAround(t, q, 0) !== null);

/**
 * Extraits pour les résultats dont la correspondance n'est pas visible : d'abord dans les champs masqués de la fiche
 * (`hidden`, dans l'ordre, avec leur libellé), sinon dans l'historique (événement le plus récent).
 */
export async function matchExcerpts<R extends { id: number }>(
  subjectType: SubjectType,
  rows: R[],
  q: string,
  opts: { visible: (r: R) => (string | null | undefined)[]; hidden: { label: string; get: (r: R) => string | null | undefined }[] },
): Promise<Map<number, SearchMatch>> {
  const out = new Map<number, SearchMatch>();
  const pending = rows.filter((r) => !containsTerm(opts.visible(r), q));
  for (const r of pending) {
    for (const h of opts.hidden) {
      // Texte sur plusieurs lignes (un matériel par ligne…) : seulement la ligne qui correspond
      const value = h.get(r);
      const line = value?.split("\n").find((l) => containsTerm([l], q)) ?? value;
      const text = excerptAround(line, q);
      if (text) {
        out.set(r.id, { source: h.label, text });
        break;
      }
    }
  }
  const ids = pending.filter((r) => !out.has(r.id)).map((r) => r.id);
  if (ids.length) {
    const events = await db
      .select({ id: historySubjects.subjectId, text: historyEvents.text })
      .from(historySubjects)
      .innerJoin(historyEvents, eq(historyEvents.id, historySubjects.eventId))
      .where(and(eq(historySubjects.subjectType, subjectType), inArray(historySubjects.subjectId, ids), like(historyEvents.text, `%${q}%`)))
      .orderBy(desc(historyEvents.occurredAt));
    for (const e of events) {
      const text = excerptAround(e.text, q);
      if (text && !out.has(e.id)) out.set(e.id, { source: "Historique", text });
    }
  }
  return out;
}
