import { expect, test } from "bun:test";
import { compareWithHubspot, hubspotActionSchema, hubspotValue, newContactProperties, pullValues, rankContacts, type HubspotContact } from "@/lib/hubspot-rules";

const contact = (c: Partial<HubspotContact>): HubspotContact => ({
  id: "1", firstName: null, lastName: null, email: null, phone: null, mobilePhone: null, company: null, jobTitle: null, address: null, postalCode: null, city: null, country: null, countryCode: null, crmUrl: null, ...c,
});

test("email : casse ignorée ; à reprendre, à compléter, différent", () => {
  const p = (email: string | null) => ({ email, phone: null, country: "FR" });
  expect(compareWithHubspot(p("Jean@Ferme.fr"), contact({ email: "jean@ferme.fr" })).email.status).toBe("same");
  expect(compareWithHubspot(p(null), contact({ email: "jean@ferme.fr" })).email.status).toBe("hubspot_only");
  expect(compareWithHubspot(p("jean@ferme.fr"), contact({})).email.status).toBe("crm_only");
  expect(compareWithHubspot(p("jean@ferme.fr"), contact({ email: "autre@ferme.fr" })).email.status).toBe("different");
  expect(compareWithHubspot(p(null), contact({})).email.status).toBe("empty");
});

test("téléphone : formats rapprochés, fixe ou mobile, doublon fixe = mobile retiré", () => {
  const person = { email: null, phone: "+33612345678", country: "FR" };
  expect(compareWithHubspot(person, contact({ mobilePhone: "06 12 34 56 78" })).phone.status).toBe("same");
  const both = compareWithHubspot({ ...person, phone: null }, contact({ phone: "+33 6 12 34 56 78", mobilePhone: "0612345678" })).phone;
  expect(both.status).toBe("hubspot_only");
  expect(both.hubspot.map((h) => h.value)).toEqual(["+33612345678"]);
  expect(compareWithHubspot(person, contact({ phone: "02 99 00 00 00" })).phone.status).toBe("different");
});

test("ordre des contacts : lié, même email, même nom et prénom", () => {
  const person = { firstName: "Éric", lastName: "Martin", email: "eric@ferme.fr", hubspotContactId: "3" };
  const ranked = rankContacts(person, [
    contact({ id: "1", firstName: "Eric", lastName: "MARTIN" }),
    contact({ id: "2", lastName: "Martin", email: "eric@ferme.fr" }),
    contact({ id: "3", firstName: "E.", lastName: "Martin" }),
    contact({ id: "1", firstName: "Eric", lastName: "Martin" }),
  ]);
  expect(ranked.map((c) => c.id)).toEqual(["3", "2", "1"]);
});

test("noms saisis autrement dans HubSpot : nom complet dans le nom, inversion, casse et accents", () => {
  const person = { firstName: "Guillaume", lastName: "Bouchard", email: null, hubspotContactId: null };
  const ranked = rankContacts(person, [
    contact({ id: "9", firstName: "Guillaume", lastName: "Martin" }),
    contact({ id: "8", firstName: "Guillaume", lastName: "Guillaume BOUCHARD" }),
    contact({ id: "7", firstName: "BOUCHARD", lastName: "guillaume" }),
  ]);
  expect(ranked.map((c) => c.id)).toEqual(["8", "7", "9"]);
});

test("prénom et nom : faute de casse ou d'accent signalée, espaces superflus ignorés", () => {
  const person = { firstName: "Guillaume", lastName: "Bouchard", email: null, phone: null, country: "FR" };
  const cmp = compareWithHubspot(person, contact({ firstName: " Guillaume ", lastName: "Guillaume BOUCHARD" }));
  expect(cmp.firstName.status).toBe("same");
  expect(cmp.lastName.status).toBe("different");
  expect(cmp.lastName.hubspot).toEqual([{ property: "lastname", value: "Guillaume BOUCHARD", raw: "Guillaume BOUCHARD" }]);
  expect(compareWithHubspot(person, contact({ firstName: "Guillame" })).firstName.status).toBe("different");
  expect(compareWithHubspot(person, contact({})).lastName.status).toBe("crm_only");
});

test("adresse : rue, code postal (espaces ignorés), commune, pays en code ISO", () => {
  const person = { email: null, phone: null, address: "12 rue des Champs", postalCode: "35000", city: "Rennes", country: "FR" };
  const cmp = compareWithHubspot(person, contact({ address: "12  rue des Champs", postalCode: "35 000", city: "RENNES", country: "France" }));
  expect(cmp.address.status).toBe("same");
  expect(cmp.postalCode.status).toBe("same");
  // Casse conservée : une faute de saisie se corrige d'un côté ou de l'autre
  expect(cmp.city.status).toBe("different");
  expect(cmp.country.status).toBe("same");
  expect(compareWithHubspot(person, contact({ countryCode: "BE" })).country.status).toBe("different");
  expect(compareWithHubspot(person, contact({})).country.status).toBe("crm_only");
  // Sans adresse dans le CRM, le pays par défaut n'est pas proposé à HubSpot
  expect(compareWithHubspot({ email: null, phone: null, country: "FR" }, contact({})).country.status).toBe("empty");
  expect(compareWithHubspot({ email: null, phone: null, country: "FR" }, contact({ country: "Belgique" })).country.status).toBe("different");
});

test("valeur reprise de HubSpot : pays en code, espaces nettoyés", () => {
  expect(hubspotValue(contact({ country: "Belgium" }), "country")).toBe("BE");
  expect(hubspotValue(contact({ city: "  Saint-Malo  " }), "city")).toBe("Saint-Malo");
  expect(hubspotValue(contact({}), "zip")).toBeNull();
});

test("nouveau contact : champs remplis seulement, pays en nom et en code avec une adresse", () => {
  expect(newContactProperties({ firstName: "Anne", lastName: "Durand", email: "anne@ferme.fr", phone: null, city: "Liège", country: "BE" })).toEqual({
    firstname: "Anne",
    lastname: "Durand",
    email: "anne@ferme.fr",
    city: "Liège",
    country: "Belgique",
    hs_country_region_code: "BE",
  });
  expect(newContactProperties({ lastName: "Durand", email: null, phone: "+33612345678", country: "FR" })).toEqual({ lastname: "Durand", phone: "+33612345678" });
});

test("reprise : l'adresse vient d'un bloc, rue et code postal effacés si la commune change", () => {
  const hs = contact({ city: "Paris", country: "France", phone: "06 12 34 56 78" });
  expect(pullValues({ city: "Auch" }, hs, { city: "city" })).toEqual({ address: "", postalCode: "", city: "Paris", country: "FR" });
  expect(pullValues({ city: "Paris" }, contact({ city: "Paris", postalCode: "75011" }), { postalCode: "zip" })).toEqual({ postalCode: "75011", city: "Paris" });
  expect(pullValues({ city: null }, hs, { phone: "phone" })).toEqual({ phone: "06 12 34 56 78" });
});

test("action HubSpot : reprise d'un seul champ acceptée (téléphone depuis le mobile)", () => {
  expect(hubspotActionSchema.parse({ contactId: "12", pull: { phone: "mobilephone" } })).toEqual({ contactId: "12", pull: { phone: "mobilephone" } });
  expect(hubspotActionSchema.parse({ contactId: "12", push: ["email"] })).toEqual({ contactId: "12", push: ["email"] });
  expect(hubspotActionSchema.parse({ create: true })).toEqual({ create: true });
  expect(hubspotActionSchema.safeParse({ contactId: "12", pull: { phone: "fax" } }).success).toBe(false);
  expect(hubspotActionSchema.safeParse({ contactId: "12", pull: { inconnu: "phone" } }).success).toBe(false);
});
