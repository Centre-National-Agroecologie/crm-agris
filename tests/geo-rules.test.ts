import { describe, expect, test } from "bun:test";
import { DEPARTMENT_SEATS, departmentSeat, framingPoints, inheritsFarmLocation, locationQueries, pickLocation, precisionWarning } from "../src/lib/geo-rules";

const r = (department: string | null, score: number, reliable = score >= 0.6) => ({ department, score, reliable });

describe("localisation automatique", () => {
  test("recherches de la plus précise à la plus large", () => {
    expect(locationQueries({ address: "Lestaridec", postalCode: "29490", city: "Guipavas" })).toEqual([
      { q: "Lestaridec 29490 Guipavas", municipalityOnly: false },
      { q: "29490 Guipavas", municipalityOnly: true },
    ]);
    expect(locationQueries({ city: "  Mesnils-sur-Iton  (Damville) " })).toEqual([{ q: "Mesnils-sur-Iton (Damville)", municipalityOnly: true }]);
    expect(locationQueries({ address: "Damville" })).toEqual([{ q: "Damville", municipalityOnly: false }]);
    // Adresse saisie d'un bloc, sans choisir dans la liste
    expect(locationQueries({ address: "Lestaridec 29490 Guipavas" })).toEqual([
      { q: "Lestaridec 29490 Guipavas", municipalityOnly: false },
      { q: "29490 Guipavas", municipalityOnly: true },
    ]);
    expect(locationQueries({ department: "27" })).toEqual([]);
    expect(locationQueries({ city: "Y" })).toEqual([]);
  });

  test("département connu : le résultat doit y être, score modeste accepté", () => {
    // « Damville » sans précision → Damvillers (55) : rejeté pour une fiche de l'Eure
    expect(pickLocation([r("55", 0.84)], "27", true)).toBeNull();
    expect(pickLocation([r("55", 0.84), r("27", 0.55, false)], "27", true)).toEqual(r("27", 0.55, false));
    expect(pickLocation([r("27", 0.3, false)], "27", true)).toBeNull();
  });

  test("recherche d'adresse : résultat fiable exigé (sinon une rue quelconque de la commune)", () => {
    expect(pickLocation([r("29", 0.48, false)], "29", false)).toBeNull();
    expect(pickLocation([r("29", 0.48, false), r("29", 0.7)], "29", false)).toEqual(r("29", 0.7));
    expect(pickLocation([r("56", 0.9)], "29", false)).toBeNull();
  });

  test("département inconnu : seulement un résultat fiable", () => {
    expect(pickLocation([r("55", 0.5)], null, true)).toBeNull();
    expect(pickLocation([r("55", 0.5), r("29", 0.8)], undefined, true)).toEqual(r("29", 0.8));
  });

  test("chef-lieu de chaque département métropolitain et d'outre-mer", () => {
    const metro = Array.from({ length: 95 }, (_, i) => String(i + 1).padStart(2, "0")).filter((d) => d !== "20");
    for (const d of [...metro, "2A", "2B", "971", "972", "973", "974", "976"]) expect(DEPARTMENT_SEATS[d]).toBeDefined();
    // Points dans la bonne zone (France métropolitaine)
    for (const d of metro) {
      const [lat, lng] = DEPARTMENT_SEATS[d]!;
      expect(lat).toBeGreaterThan(41);
      expect(lat).toBeLessThan(51.2);
      expect(lng).toBeGreaterThan(-5);
      expect(lng).toBeLessThan(9.6);
    }
    expect(departmentSeat("27")).toEqual({ lat: 49.024, lng: 1.151 });
    expect(departmentSeat(null)).toBeNull();
    expect(departmentSeat("99")).toBeNull();
  });

  test("avertissement seulement pour un point approximatif", () => {
    expect(precisionWarning(null)).toBeNull();
    expect(precisionWarning("adresse")).toBeNull();
    expect(precisionWarning("commune")).toContain("centre de la commune");
    expect(precisionWarning("departement")).toContain("chef-lieu");
  });
});

describe("inheritsFarmLocation", () => {
  test("sans point : prend celui de sa ferme", () => {
    expect(inheritsFarmLocation({ lat: null, geoPrecision: null })).toBe(true);
  });
  test("point au chef-lieu du département ou déjà déduit de la ferme : remplacé par la ferme", () => {
    expect(inheritsFarmLocation({ lat: 48.1, geoPrecision: "departement" })).toBe(true);
    expect(inheritsFarmLocation({ lat: 48.1, geoPrecision: "ferme" })).toBe(true);
  });
  test("localisation propre (adresse, commune, point saisi) : gardée", () => {
    expect(inheritsFarmLocation({ lat: 48.1, geoPrecision: "commune" })).toBe(false);
    expect(inheritsFarmLocation({ lat: 48.1, geoPrecision: "adresse" })).toBe(false);
    expect(inheritsFarmLocation({ lat: 48.1, geoPrecision: null })).toBe(false);
  });
});

describe("framingPoints : cadrage des cartes", () => {
  const rennes = { lat: 48.11, lng: -1.68 };
  const ajaccio = { lat: 41.93, lng: 8.74 };
  const rabat = { lat: 34.02, lng: -6.83 };
  const quebec = { lat: 46.81, lng: -71.21 };
  test("les points étrangers ne dézooment pas une carte surtout française", () => {
    expect(framingPoints([rennes, rabat, quebec, ajaccio])).toEqual([rennes, ajaccio]);
  });
  test("aucun point en France : tous les points", () => {
    expect(framingPoints([rabat, quebec])).toEqual([rabat, quebec]);
  });
});
