import { expect, test } from "bun:test";
import { candidatePairs, duplicateReasons, type FarmFingerprint } from "@/lib/dedup-rules";

const farm = (over: Partial<FarmFingerprint> & { id: number }): FarmFingerprint => ({ name: `Ferme ${over.id}`, lat: null, lng: null, phones: [], emails: [], ...over });

test("détecte un téléphone commun", () => {
  expect(duplicateReasons(farm({ id: 1, phones: ["+33612345678"] }), farm({ id: 2, phones: ["+33612345678"] }))).toEqual(["phone"]);
});

test("détecte un nom équivalent et des points GPS proches", () => {
  const a = farm({ id: 1, name: "GAEC des Prés", lat: 48.1, lng: -1.6 });
  const b = farm({ id: 2, name: "Ferme des pres", lat: 48.1005, lng: -1.6005 });
  expect(duplicateReasons(a, b)).toEqual(["name", "gps"]);
});

test("pas de doublon sans critère commun", () => {
  expect(duplicateReasons(farm({ id: 1, lat: 48, lng: 2 }), farm({ id: 2, lat: 45, lng: 4 }))).toEqual([]);
});

test("candidatePairs ne renvoie chaque paire qu'une fois, triée par nombre de critères", () => {
  const prints = [
    farm({ id: 3, name: "Les Peupliers", emails: ["a@x.fr"], phones: ["+33600000000"] }),
    farm({ id: 1, name: "Peupliers", emails: ["a@x.fr"], phones: ["+33600000000"] }),
    farm({ id: 2, name: "Autre", phones: ["+33611111111"] }),
    farm({ id: 4, name: "Encore", phones: ["+33611111111"] }),
  ];
  const pairs = candidatePairs(prints);
  expect(pairs.map((p) => [p.a.id, p.b.id])).toEqual([[1, 3], [2, 4]]);
  expect(pairs[0]!.reasons).toEqual(["phone", "email", "name"]);
});
