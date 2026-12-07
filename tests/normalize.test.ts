import { describe, expect, test } from "bun:test";
import { departmentFromPostalCode, distanceMeters, excerptAround, formatPhone, nameKey, normalizeEmail, normalizePhone } from "@/lib/normalize";

describe("normalizePhone", () => {
  test.each([
    ["06 12 34 56 78", "+33612345678"],
    ["06.12.34.56.78", "+33612345678"],
    ["+33 6 12 34 56 78", "+33612345678"],
    ["0033612345678", "+33612345678"],
    ["612345678", "+33612345678"],
    ["+32 470 12 34 56", "+32470123456"],
  ])("%s → %s", (input, expected) => expect(normalizePhone(input)).toBe(expected));

  test("rejette les valeurs invalides", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });
});

test("formatPhone", () => {
  expect(formatPhone("+33612345678")).toBe("06 12 34 56 78");
  expect(formatPhone("+32470123456")).toBe("+32 470 12 34 56");
  expect(formatPhone("+999123")).toBe("+999123"); // indicatif inconnu : tel quel
});

test("normalizeEmail", () => {
  expect(normalizeEmail("  Jean.Dupont@Exemple.FR ")).toBe("jean.dupont@exemple.fr");
  expect(normalizeEmail("pas-un-email")).toBeNull();
});

test("nameKey ignore accents, casse, formes juridiques et mots vides", () => {
  expect(nameKey("GAEC de la Ferme des Prés")).toBe(nameKey("Ferme des pres"));
  expect(nameKey("EARL Les Châtaigniers")).toBe("chataigniers");
});

test("distanceMeters", () => {
  const paris = { lat: 48.8566, lng: 2.3522 };
  const lyon = { lat: 45.764, lng: 4.8357 };
  expect(distanceMeters(paris, lyon) / 1000).toBeCloseTo(392, -1);
  expect(distanceMeters(paris, paris)).toBe(0);
});

test.each([
  ["35000", "35"],
  ["20000", "2A"],
  ["20200", "2B"],
  ["97400", "974"],
  ["1234", null],
])("departmentFromPostalCode(%s) = %s", (cp, dept) => expect(departmentFromPostalCode(cp)).toBe(dept));

test("emptyToNull efface les chaînes vides sans toucher au reste", async () => {
  const { emptyToNull } = await import("@/lib/normalize");
  expect(emptyToNull({ a: "", b: "  ", c: "x", d: 0, e: undefined }) as Record<string, unknown>).toEqual({ a: null, b: null, c: "x", d: 0, e: undefined });
});

test("strictPhone / strictEmail : vide → null, invalide → erreur", async () => {
  const { strictEmail, strictPhone } = await import("@/lib/normalize");
  expect(strictPhone("")).toBeNull();
  expect(strictPhone("06 12 34 56 78")).toBe("+33612345678");
  expect(() => strictPhone("12")).toThrow("Téléphone invalide");
  expect(strictEmail(" ")).toBeNull();
  expect(strictEmail("A@B.fr")).toBe("a@b.fr");
  expect(() => strictEmail("pas-un-email")).toThrow("Email invalide");
});

describe("excerptAround", () => {
  const text = "Commentaires : Exploitation grande culture et production d énergie photovoltaïque\n4 ans de SD et couverts permanents";
  test("trouve le terme sans tenir compte des accents ni de la casse", () => {
    expect(excerptAround(text, "PHOTOVOLTAIQUE", 20)).toBe("…d énergie photovoltaïque 4 ans de SD et…");
    expect(excerptAround(text, "énergie", 1000)).toBe(text.replace(/\s+/g, " "));
  });
  test("null si absent ou vide", () => {
    expect(excerptAround(text, "méthanisation")).toBeNull();
    expect(excerptAround(null, "x")).toBeNull();
    expect(excerptAround(text, "  ")).toBeNull();
  });
});
