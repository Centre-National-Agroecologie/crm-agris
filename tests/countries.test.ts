import { describe, expect, test } from "bun:test";
import { countryName, normalizeCountry, placeLabel } from "../src/lib/countries";
import { departmentFromPostalCode, formatPhone, normalizePhone } from "../src/lib/normalize";
import { locationsDiffer } from "../src/lib/dedup-rules";

describe("normalizeCountry", () => {
  test("codes et noms, français ou anglais, sans accents", () => {
    expect(normalizeCountry("be")).toBe("BE");
    expect(normalizeCountry("Belgique")).toBe("BE");
    expect(normalizeCountry("Belgium")).toBe("BE");
    expect(normalizeCountry("Sénégal")).toBe("SN");
    expect(normalizeCountry("senegal")).toBe("SN");
    expect(normalizeCountry("Maroc")).toBe("MA");
    expect(normalizeCountry("Suisse")).toBe("CH");
    expect(normalizeCountry("Wallonie")).toBe("BE");
  });
  test("inconnu ou vide", () => {
    expect(normalizeCountry("Atlantide")).toBeNull();
    expect(normalizeCountry("XX")).toBeNull();
    expect(normalizeCountry("")).toBeNull();
  });
  test("nom français", () => {
    expect(countryName("BE")).toBe("Belgique");
    expect(countryName("CI")).toBe("Côte d’Ivoire");
  });
});

test("placeLabel : département en France, pays ailleurs", () => {
  expect(placeLabel({ city: "Guipavas", department: "29", country: "FR" })).toBe("Guipavas (29)");
  expect(placeLabel({ city: "Guipavas", department: "29" })).toBe("Guipavas (29)");
  expect(placeLabel({ city: "Bastogne", country: "BE" })).toBe("Bastogne, Belgique");
  expect(placeLabel({ region: "Wallonie", country: "BE" })).toBe("Wallonie, Belgique");
});

describe("téléphones selon le pays", () => {
  test("France par défaut", () => {
    expect(normalizePhone("06 12 34 56 78")).toBe("+33612345678");
  });
  test("numéro national d'un autre pays", () => {
    expect(normalizePhone("0471 23 45 67", "BE")).toBe("+32471234567");
    expect(normalizePhone("06 61 23 45 67", "MA")).toBe("+212661234567");
    expect(normalizePhone("77 123 45 67", "SN")).toBe("+221771234567");
    expect(normalizePhone("06 12 34 56 78", "BE")).toBe("+32612345678");
  });
  test("format international toujours accepté ; pays sans règle : + exigé", () => {
    expect(normalizePhone("+32 471 23 45 67", "FR")).toBe("+32471234567");
    expect(normalizePhone("0123 456 789", "KE")).toBeNull();
    expect(normalizePhone("+254 712 345 678", "KE")).toBe("+254712345678");
  });
  test("affichage", () => {
    expect(formatPhone("+33612345678")).toBe("06 12 34 56 78");
    expect(formatPhone("+32471234567")).toBe("+32 471 23 45 67");
  });
});

test("département seulement en France", () => {
  expect(departmentFromPostalCode("79098")).toBe("79");
  expect(departmentFromPostalCode("79098", "DE")).toBeNull();
});

test("doublons : deux fermes de même nom dans deux pays différents ne sont pas rapprochées", () => {
  const base = { name: "Ferme du Château", lat: null, lng: null, phones: [], emails: [] };
  expect(locationsDiffer({ ...base, id: 1, country: "BE" }, { ...base, id: 2 })).toBe(true);
  expect(locationsDiffer({ ...base, id: 1, country: "FR" }, { ...base, id: 2 })).toBe(false);
});
