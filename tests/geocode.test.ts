import { expect, test } from "bun:test";
import { assessResult } from "@/lib/geocode";

test("lieu-dit introuvable : score faible → non fiable", () => {
  // Cas réel : « Lestaridec 29490 Guipavas » renvoyait « Rue de Brest » avec un score de 0,48
  const r = assessResult("Lestaridec 29490 Guipavas", { score: 0.48, postalCode: "29490", precision: "rue" });
  expect(r.reliable).toBe(false);
});

test("code postal différent de la requête → non fiable", () => {
  expect(assessResult("Route de Rambaud 05000", { score: 0.9, postalCode: "05100", precision: "rue" }).reliable).toBe(false);
});

test("commune seule : fiable mais signalée comme approximative", () => {
  const r = assessResult("29190 Lothey", { score: 0.93, postalCode: "29190", precision: "commune" });
  expect(r).toEqual({ reliable: true, warning: expect.stringContaining("centre de la commune") });
});

test("adresse précise : fiable sans avertissement", () => {
  expect(assessResult("136 Route de Rouen 76220 La Feuillie", { score: 0.95, postalCode: "76220", precision: "adresse" })).toEqual({ reliable: true });
});
