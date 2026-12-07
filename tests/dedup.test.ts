import { expect, test } from "bun:test";
import { candidatePairs, duplicateReasons, editDistance, isApproxPrecision, locationsDiffer, similarNames, type FarmFingerprint } from "@/lib/dedup-rules";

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

test("candidatePairs : une ferme avec deux contacts homonymes n'est pas son propre doublon", () => {
  const same = { firstName: "Stéphane", lastName: "Billotte" };
  const pairs = candidatePairs([farm({ id: 525, name: "SCEA de la Bussière", lat: 47.1, lng: 4.2, contacts: [same, same] })]);
  expect(pairs).toEqual([]);
});

test("nom presque identique (faute de frappe), pas pour des noms courts ou différents", () => {
  expect(editDistance("monmusson", "montmussoon")).toBe(2);
  expect(similarNames("EARL du Haut Monmusson", "EARL du Haut Montmussoon")).toBe(true);
  expect(similarNames("GAEC Raux", "GAEC Roux")).toBe(false); // trop court pour être sûr
  expect(similarNames("Ferme des Peupliers", "Ferme des Tilleuls")).toBe(false);
  const reasons = duplicateReasons(farm({ id: 1, name: "EARL du Haut Monmusson" }), farm({ id: 2, name: "EARL du Haut Montmussoon" }));
  expect(reasons).toEqual(["similar_name"]);
});

test("même agriculteur (nom et prénom) : doublon possible même sans coordonnée commune", () => {
  const a = farm({ id: 1, name: "GAEC du Grand Sard", contacts: [{ firstName: "Denis", lastName: "Raux" }] });
  const b = farm({ id: 2, name: "GAEC Raux", contacts: [{ firstName: "denis", lastName: "RAUX" }] });
  expect(duplicateReasons(a, b)).toEqual(["contact"]);
  // Nom seul (prénom inconnu) : trop ambigu
  expect(duplicateReasons(a, farm({ id: 3, contacts: [{ firstName: null, lastName: "Raux" }] }))).toEqual([]);
  expect(candidatePairs([a, b]).map((p) => p.reasons)).toEqual([["contact"]]);
});

test("même nom dans deux départements : fermes distinctes", () => {
  const a = farm({ id: 1, name: "La ferme du château", department: "14" });
  expect(duplicateReasons(a, farm({ id: 2, name: "Ferme du Château", department: "70" }))).toEqual([]);
  expect(duplicateReasons(a, farm({ id: 3, name: "Ferme du Château", department: "14" }))).toEqual(["name"]);
  // Département inconnu d'un côté : le nom suffit
  expect(duplicateReasons(a, farm({ id: 4, name: "Ferme du Château" }))).toEqual(["name"]);
  // Le même agriculteur reste un doublon possible, même dans un autre département
  const c = [{ firstName: "Jean", lastName: "Billotte" }];
  expect(duplicateReasons(farm({ id: 5, department: "89", contacts: c }), farm({ id: 6, department: "21", contacts: c }))).toEqual(["contact"]);
});

test("nom proche mais points précis éloignés : fermes distinctes", () => {
  const a = farm({ id: 1, name: "Ferme de Sébastien Bonnet", lat: 47.2, lng: 6.1 });
  const b = farm({ id: 2, name: "Ferme de Sebastien Poncet", lat: 45.5, lng: 5.6 });
  expect(locationsDiffer(a, b)).toBe(true);
  expect(duplicateReasons(a, b)).toEqual([]);
  // Point approximatif (chef-lieu) : la distance ne contredit pas le nom
  expect(duplicateReasons({ ...a, approxPoint: true }, b)).toEqual(["similar_name"]);
});

test("un point approximatif ne compte pas comme GPS commun", () => {
  const a = farm({ id: 1, name: "Les Peupliers", lat: 48.1, lng: -1.6 });
  const b = farm({ id: 2, name: "Les Tilleuls", lat: 48.1, lng: -1.6 });
  expect(duplicateReasons(a, b)).toEqual(["gps"]);
  expect(duplicateReasons(a, { ...b, approxPoint: true })).toEqual([]);
  expect(candidatePairs([a, { ...b, approxPoint: true }])).toEqual([]);
  expect(isApproxPrecision("commune")).toBe(true);
  expect(isApproxPrecision("adresse")).toBe(false);
  expect(isApproxPrecision(null)).toBe(false);
});
