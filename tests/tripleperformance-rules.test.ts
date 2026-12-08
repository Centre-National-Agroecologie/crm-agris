import { expect, test } from "bun:test";
import { normalizePageTitle, planRealignment, projectKey, projectNameFromAttribute } from "@/lib/tripleperformance-rules";

test("titres de page comparables (espaces, « _ », majuscule initiale)", () => {
  expect(normalizePageTitle("EARL_Besnard")).toBe("EARL Besnard");
  expect(normalizePageTitle("  ferme  de la  Prairie ")).toBe("Ferme de la Prairie");
});

test("noms de projets rapprochés sans casse ni accents ni ponctuation", () => {
  expect(projectKey("SOL Couvert")).toBe(projectKey("Sol couvert"));
  expect(projectKey("Pâtur’Ajuste")).toBe(projectKey("Patur'ajuste"));
  expect(projectKey("Massification")).not.toBe(projectKey("Massification de l'agroécologie"));
});

test("valeurs de l'attribut : catégorie gardée, autre espace de noms écarté", () => {
  expect(projectNameFromAttribute("Conserwa")).toBe("Conserwa");
  expect(projectNameFromAttribute("Catégorie:Fiches DEPHY")).toBe("Fiches DEPHY");
  expect(projectNameFromAttribute("Structure:Ver de Terre Production")).toBeNull();
});

const crm = [
  { id: 8, name: "AF4EU" },
  { id: 9, name: "Sol Couvert" },
  { id: 10, name: "CoAgroEco" },
];
const attribute = new Map([
  ["EARL Besnard", ["SOL Couvert", "Conserwa"]],
  ["Vidéo : semis direct", ["CoAgroEco"]],
  ["Ferme sans lien CRM", ["Urbane"]],
]);
const url = (title: string) => `https://wiki.tripleperformance.fr/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

test("projets du wiki retirés s'ils ne sont pas justifiés, autres projets gardés, projets manquants créés", () => {
  const plan = planRealignment(
    [
      // Conforme pour Sol Couvert, Conserwa à créer ; AF4EU (absent du wiki) gardé
      { id: 1, name: "EARL Besnard", urls: [url("EARL Besnard")], projects: [{ id: 8, name: "AF4EU" }, { id: 9, name: "Sol Couvert" }] },
      // Page sans attribut : Sol Couvert retiré, AF4EU gardé
      { id: 2, name: "Ferme B", urls: [url("Autre page")], projects: [{ id: 8, name: "AF4EU" }, { id: 9, name: "Sol Couvert" }] },
      // Déjà conforme : absente du plan
      { id: 3, name: "Ferme C", urls: [url("Vidéo : semis direct")], projects: [{ id: 10, name: "CoAgroEco" }] },
    ],
    attribute,
    crm,
  );
  expect(plan.tripleperformanceProjects.map((p) => p.name)).toEqual(["Sol Couvert", "CoAgroEco"]);
  expect(plan.createProjects).toEqual(["Conserwa"]);
  expect(plan.farms).toEqual([
    { farmId: 1, name: "EARL Besnard", remove: [], add: [{ name: "Conserwa" }] },
    { farmId: 2, name: "Ferme B", remove: [{ id: 9, name: "Sol Couvert" }], add: [] },
  ]);
});
