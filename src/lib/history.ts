/**
 * Historique des interactions : chaque modification passe par `recordEvent`,
 * et les ajouts manuels (appel, mail, visite…) aussi.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { farms, historyEvents, historySubjects, persons, projects, structures, tags, users, type HistorySubjectType, historyKinds } from "@/db/schema";
import { describeEventData, referencedIds, type Names } from "./history-format";

export type Subject = { type: HistorySubjectType; id: number };
type Kind = (typeof historyKinds)[number];

export async function recordEvent(opts: {
  subjects: Subject[];
  kind: Kind;
  text?: string | null;
  data?: unknown;
  authorId?: number | null;
  origin?: string;
  occurredAt?: Date;
}, q: Executor = db) {
  const [res] = await q.insert(historyEvents).values({
    kind: opts.kind,
    text: opts.text ?? null,
    data: opts.data ?? null,
    authorId: opts.authorId ?? null,
    origin: opts.origin ?? "web",
    occurredAt: opts.occurredAt ?? new Date(),
  });
  const eventId = res.insertId;
  if (opts.subjects.length) {
    await q.insert(historySubjects).values(opts.subjects.map((s) => ({ eventId, subjectType: s.type, subjectId: s.id })));
  }
  return eventId;
}

/** Calcule la liste des champs modifiés, à stocker dans `data` d'un événement "updated". */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(after)) {
    if (value !== undefined && JSON.stringify(before[key]) !== JSON.stringify(value)) {
      changes[key] = { from: before[key], to: value };
    }
  }
  return changes;
}

/** Événements d'une fiche, du plus récent au plus ancien, avec le détail lisible des modifications (`details`) */
export async function listEvents(subject: Subject, limit = 100) {
  const ids = db
    .select({ id: historySubjects.eventId })
    .from(historySubjects)
    .where(and(eq(historySubjects.subjectType, subject.type), eq(historySubjects.subjectId, subject.id)));
  return db
    .select({
      id: historyEvents.id,
      occurredAt: historyEvents.occurredAt,
      kind: historyEvents.kind,
      text: historyEvents.text,
      data: historyEvents.data,
      origin: historyEvents.origin,
      authorName: users.name,
    })
    .from(historyEvents)
    .leftJoin(users, eq(users.id, historyEvents.authorId))
    .where(inArray(historyEvents.id, ids))
    .orderBy(desc(historyEvents.occurredAt), desc(historyEvents.id))
    .limit(limit)
    .then(withDetails);
}

/** Ajoute à chaque événement ses lignes de détail, après avoir résolu en une requête par table les noms cités */
async function withDetails<T extends { data: unknown }>(events: T[]) {
  const wanted = { tag: new Set<number>(), project: new Set<number>(), structure: new Set<number>(), farm: new Set<number>(), person: new Set<number>() };
  for (const e of events) for (const [kind, list] of Object.entries(referencedIds(e.data))) for (const id of list) wanted[kind as keyof Names].add(id);
  const fetch = async (set: Set<number>, query: (ids: number[]) => Promise<{ id: number; name: string }[]>) =>
    new Map(set.size ? (await query([...set])).map((r) => [r.id, r.name] as const) : []);
  const names: Names = {
    tag: await fetch(wanted.tag, (ids) => db.select({ id: tags.id, name: tags.name }).from(tags).where(inArray(tags.id, ids))),
    project: await fetch(wanted.project, (ids) => db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, ids))),
    structure: await fetch(wanted.structure, (ids) => db.select({ id: structures.id, name: structures.name }).from(structures).where(inArray(structures.id, ids))),
    farm: await fetch(wanted.farm, (ids) => db.select({ id: farms.id, name: farms.name }).from(farms).where(inArray(farms.id, ids))),
    person: await fetch(wanted.person, async (ids) =>
      (await db.select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName }).from(persons).where(inArray(persons.id, ids))).map((p) => ({
        id: p.id,
        name: [p.firstName, p.lastName].filter(Boolean).join(" "),
      })),
    ),
  };
  return events.map((e) => ({ ...e, details: describeEventData(e.data, names) }));
}

/**
 * Fiches supprimées : on retire leurs liens avec l'historique, puis les événements qui ne concernaient qu'elles.
 * Les événements partagés avec d'autres fiches (un appel noté sur la ferme ET le contact…) restent sur celles-ci.
 */
export async function forgetSubjects(type: HistorySubjectType, ids: number[], q: Executor = db) {
  if (!ids.length) return;
  const where = and(eq(historySubjects.subjectType, type), inArray(historySubjects.subjectId, ids));
  const eventIds = (await q.select({ id: historySubjects.eventId }).from(historySubjects).where(where)).map((r) => r.id);
  await q.delete(historySubjects).where(where);
  if (!eventIds.length) return;
  const stillUsed = new Set(
    (await q.select({ id: historySubjects.eventId }).from(historySubjects).where(inArray(historySubjects.eventId, eventIds))).map((r) => r.id),
  );
  const orphans = eventIds.filter((id) => !stillUsed.has(id));
  if (orphans.length) await q.delete(historyEvents).where(inArray(historyEvents.id, orphans));
}
