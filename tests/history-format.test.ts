import { expect, test } from "bun:test";
import { describeEventData, referencedIds } from "@/lib/history-format";

test("champs modifiés : libellé, valeur avant → après, vide signalé", () => {
  const lines = describeEventData({ changes: { city: { from: "Rennes", to: "Vitré" }, contactProcedure: { from: null, to: "Passer par Marie" } } });
  expect(lines).toEqual([
    { label: "Commune", from: "Rennes", to: "Vitré" },
    { label: "Procédure de contact", from: "(vide)", to: "Passer par Marie" },
  ]);
});

test("statut, booléens et téléphone lisibles ; coordonnées GPS masquées", () => {
  const lines = describeEventData({
    changes: {
      status: { from: "active", to: "do_not_contact" },
      isAdvisor: { from: false, to: true },
      phone: { from: null, to: "+33612345678" },
      lat: { from: 48.1, to: 48.2 },
    },
  });
  expect(lines).toEqual([
    { label: "Statut", from: "sollicitable", to: "ne plus solliciter" },
    { label: "Personne relais", from: "non", to: "oui" },
    { label: "Téléphone", from: "(vide)", to: "06 12 34 56 78" },
  ]);
});

test("tags, projets et liens nommés ; éléments supprimés depuis comptés", () => {
  const names = { tag: new Map([[1, "Blé"], [2, "Orge"]]), project: new Map([[8, "AF4EU"]]) };
  const data = {
    changes: {},
    addedTagIds: [1, 2],
    removedTagIds: [99],
    addedProjects: [8, "Nouveau projet"],
    projectNotes: [{ projectId: 8, from: null, to: "Ferme pilote" }],
    addedLinks: [{ url: "https://exemple.fr" }],
    removedLinks: [{ url: "https://old.fr", title: "Ancien site" }],
  };
  expect(describeEventData(data, names)).toEqual([
    { label: "Tags ajoutés", value: "Blé, Orge" },
    { label: "Tags retirés", value: "1 supprimé depuis" },
    { label: "Projets ajoutés", value: "AF4EU, Nouveau projet" },
    { label: "Commentaire du projet AF4EU", from: "(vide)", to: "Ferme pilote" },
    { label: "Liens ajoutés", value: "https://exemple.fr" },
    { label: "Liens retirés", value: "Ancien site" },
  ]);
});

test("événement sans modification détaillée : aucune ligne", () => {
  expect(describeEventData(null)).toEqual([]);
  expect(describeEventData({ changes: {}, addedTagIds: [], removedTagIds: [] })).toEqual([]);
});

test("identifiants à résoudre", () => {
  const ids = referencedIds({ addedTagIds: [1], removedProjectIds: [3], addedProjects: [4, "x"], projectNotes: [{ projectId: 5 }], changes: { sourcePersonId: { from: null, to: 7 } } });
  expect(ids.tag).toEqual([1]);
  expect(ids.project.sort()).toEqual([3, 4, 5]);
  expect(ids.person).toEqual([7]);
});
