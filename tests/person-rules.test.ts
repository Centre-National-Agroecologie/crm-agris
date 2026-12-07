import { expect, test } from "bun:test";
import { duplicateContactPairs, isSameContact, isSamePerson, mergedPersonValues, sameFirstName } from "@/lib/person-rules";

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

test("fusion de fermes : homonymes sans coordonnées contradictoires = même contact", () => {
  const a = { id: 845, firstName: "Stéphane", lastName: "Billotte" };
  const b = { id: 652, firstName: "Stephane", lastName: "BILLOTTE" };
  expect(duplicateContactPairs([a, b])).toEqual([[652, 845]]);
});

test("fusion de fermes : associés, prénom absent d'un seul côté ou emails différents = contacts distincts", () => {
  expect(isSameContact({ id: 1, firstName: "Olivier", lastName: "Abily" }, { id: 2, firstName: "Jacques", lastName: "Abily" })).toBe(false);
  expect(isSameContact({ id: 1, firstName: null, lastName: "Abily" }, { id: 2, firstName: "Jacques", lastName: "Abily" })).toBe(false);
  expect(isSameContact({ id: 1, firstName: "Jo", lastName: "Abily", email: "a@x.fr" }, { id: 2, firstName: "Jo", lastName: "Abily", email: "b@x.fr" })).toBe(false);
  expect(isSameContact({ id: 1, firstName: "Jo", lastName: "Abily", email: "a@x.fr" }, { id: 2, firstName: "Jo", lastName: "Abily" })).toBe(true);
});

test("fusion de personnes : la fiche gardée est complétée, pas écrasée", () => {
  const keep = { firstName: "Jo", phone: null, email: "a@x.fr", notes: "Rencontré au salon", description: null, isFarmer: false, isAdvisor: true, status: "active", statusReason: null, city: null, postalCode: null, lat: null, geoPrecision: null };
  const other = { firstName: "Jo", phone: "+33600000000", email: "b@x.fr", notes: "Appelé en mars", description: "Maraîcher", isFarmer: true, isAdvisor: false, status: "active", statusReason: null, city: "Rennes", postalCode: "35000", lat: 48.1, geoPrecision: "commune" };
  const v = mergedPersonValues<Record<string, unknown>>(keep, other);
  expect(v).toMatchObject({ phone: "+33600000000", notes: "Rencontré au salon\n\nAppelé en mars", description: "Maraîcher", isFarmer: true, city: "Rennes", lat: 48.1 });
  expect(v.email).toBeUndefined();
  expect(v.isAdvisor).toBeUndefined();
});

test("fusion de personnes : « ne plus solliciter » est conservé", () => {
  const v = mergedPersonValues<Record<string, unknown>>({ status: "active", statusReason: null }, { status: "do_not_contact", statusReason: "Demande RGPD" });
  expect(v).toMatchObject({ status: "do_not_contact", statusReason: "Demande RGPD" });
});
