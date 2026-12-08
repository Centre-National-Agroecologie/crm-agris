/**
 * Localisation par défaut des personnes : sans localisation propre, une personne est placée au point de la ferme dont
 * elle est contact (`geoPrecision` = « ferme »), pour être trouvée par la carte. Appelé à chaque changement qui peut
 * la modifier : création ou modification de la personne, lien ou retrait d'une ferme, ferme déplacée ou fusionnée.
 * Une personne sans commune propre prend aussi le pays de sa ferme (contact d'une ferme belge…).
 * Donnée déduite : pas d'événement d'historique (comme le géocodage automatique).
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, type Executor } from "@/db";
import { farmContacts, farms, persons } from "@/db/schema";
import { inheritsFarmLocation } from "./geo-rules";
import { locate } from "./geocode";

export async function syncPersonLocations(personIds: number[], q: Executor = db) {
  for (const id of new Set(personIds)) {
    const [p] = await q
      .select({ lat: persons.lat, lng: persons.lng, geoPrecision: persons.geoPrecision, address: persons.address, postalCode: persons.postalCode, city: persons.city, department: persons.department, country: persons.country, region: persons.region })
      .from(persons)
      .where(eq(persons.id, id));
    if (!p || !inheritsFarmLocation(p)) continue;
    // Ferme principale d'abord, puis la plus ancienne
    const [farm] = await q
      .select({ lat: farms.lat, lng: farms.lng, country: farms.country })
      .from(farmContacts)
      .innerJoin(farms, eq(farms.id, farmContacts.farmId))
      .where(and(eq(farmContacts.personId, id), isNull(farms.mergedIntoId), isNotNull(farms.lat), isNotNull(farms.lng)))
      .orderBy(desc(farmContacts.isPrimary), asc(farms.id))
      .limit(1);
    if (farm) {
      // Sans adresse, commune ni code postal propres, la personne est dans le pays de sa ferme
      const ownPlace = p.address || p.city || p.postalCode;
      const country = !ownPlace && p.country !== farm.country ? { country: farm.country, department: farm.country === "FR" ? p.department : null } : {};
      if (p.lat !== farm.lat || p.lng !== farm.lng || p.geoPrecision !== "ferme" || Object.keys(country).length) {
        await q.update(persons).set({ lat: farm.lat, lng: farm.lng, geoPrecision: "ferme", ...country }).where(eq(persons.id, id));
      }
    } else if (p.geoPrecision === "ferme") {
      // Plus de ferme localisée : point recalculé à partir de ce qu'on sait de la personne (sinon effacé)
      const found = await locate(p);
      await q
        .update(persons)
        .set(found ? { lat: found.lat, lng: found.lng, geoPrecision: found.geoPrecision } : { lat: null, lng: null, geoPrecision: null })
        .where(eq(persons.id, id));
    }
  }
}

/** Contacts d'une ou plusieurs fermes (à resynchroniser quand le point de la ferme change) */
export async function syncFarmContactsLocation(farmIds: number[], q: Executor = db) {
  if (!farmIds.length) return;
  const rows = await q.select({ personId: farmContacts.personId }).from(farmContacts).where(inArray(farmContacts.farmId, farmIds));
  await syncPersonLocations(rows.map((r) => r.personId), q);
}
