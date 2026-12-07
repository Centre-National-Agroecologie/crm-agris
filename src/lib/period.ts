/**
 * Période d'un projet (fonction pure, testée) : critère de recherche « en cours / à venir / terminés ».
 */
export const projectPeriods = ["current", "upcoming", "past", "undated"] as const;
export type ProjectPeriod = (typeof projectPeriods)[number];

export const PERIOD_LABELS: Record<ProjectPeriod, string> = { current: "En cours", upcoming: "À venir", past: "Terminés", undated: "Sans dates" };

const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : null);

/** Un projet sans date de fin est en cours une fois commencé ; sans aucune date, il est « sans dates » */
export function projectPeriod(p: { startDate: Date | string | null; endDate: Date | string | null }, now = Date.now()): ProjectPeriod {
  const start = time(p.startDate);
  const end = time(p.endDate);
  if (start == null && end == null) return "undated";
  if (start != null && start > now) return "upcoming";
  if (end != null && end < now) return "past";
  return "current";
}
