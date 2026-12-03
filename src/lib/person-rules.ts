/** Règles d'identité des personnes (fonctions pures, testées dans tests/person-rules.test.ts). */
import { nameKey } from "./normalize";

type NamePart = { firstName?: string | null; lastName: string };

/** Prénoms compatibles : identiques, ou l'un est l'initiale de l'autre (« J. » / « Jean »), ou l'un est inconnu. */
export function sameFirstName(a?: string | null, b?: string | null): boolean {
  const ka = nameKey(a);
  const kb = nameKey(b);
  if (!ka || !kb) return true;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length === 1 && long.startsWith(short);
}

/**
 * Deux fiches désignent-elles la même personne, sachant qu'elles partagent déjà un email ou un téléphone ?
 * Les associés d'un GAEC partagent souvent email et téléphone : on exige aussi le même nom ET un prénom compatible.
 */
export function isSamePerson(a: NamePart, b: NamePart): boolean {
  return nameKey(a.lastName) === nameKey(b.lastName) && sameFirstName(a.firstName, b.firstName);
}
