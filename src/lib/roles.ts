/** Rôles d'une personne (cases « Conseiller » et « Agriculteur » de la fiche) ; une personne peut avoir les deux */
export const personRoles = ["advisor", "farmer"] as const;
export type PersonRole = (typeof personRoles)[number];
export const ROLE_LABELS: Record<PersonRole, string> = { advisor: "Personnes relais", farmer: "Agriculteurs" };

/** Rôles lus dans l'URL (?role=advisor&role=farmer), les valeurs inconnues sont ignorées */
export function parseRoles(values: string[]): PersonRole[] {
  return personRoles.filter((r) => values.includes(r));
}
