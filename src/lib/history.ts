/**
 * Historique des interactions : chaque modification passe par `recordEvent`,
 * et les ajouts manuels (appel, mail, visite…) aussi.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { historyEvents, historySubjects, users, type HistorySubjectType, historyKinds } from "@/db/schema";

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
    .limit(limit);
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
