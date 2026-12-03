import { expect, test } from "bun:test";
import { isSamePerson, sameFirstName } from "@/lib/person-rules";

test("les associés d'un GAEC (même nom, prénoms différents) sont des personnes distinctes", () => {
  expect(isSamePerson({ firstName: "Olivier", lastName: "Abily" }, { firstName: "Jacques", lastName: "Abily" })).toBe(false);
});

test("même personne malgré la casse, les accents et les tirets", () => {
  expect(isSamePerson({ firstName: "Jean-François", lastName: "Sarreau" }, { firstName: "jean francois", lastName: "SARREAU" })).toBe(true);
});

test("prénom inconnu ou initiale : considéré comme compatible", () => {
  expect(sameFirstName(null, "Thierry")).toBe(true);
  expect(sameFirstName("T.", "Thierry")).toBe(true);
  expect(sameFirstName("T.", "Patrick")).toBe(false);
});

test("nom de famille différent : personnes distinctes", () => {
  expect(isSamePerson({ firstName: "Sylvain", lastName: "Delahaie" }, { firstName: "Sylvain", lastName: "Delahaye" })).toBe(false);
});
