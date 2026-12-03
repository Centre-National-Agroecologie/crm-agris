/** Recherche globale : fermes, personnes (agriculteurs et conseillers), structures et projets en une seule requête. */
import { searchFarms } from "./farms";
import { searchPersons } from "./persons";
import { searchProjects } from "./projects";
import { searchStructures } from "./structures";

export async function globalSearch(q: string, limit = 8) {
  const term = q.trim();
  if (term.length < 2) return { farms: [], persons: [], structures: [], projects: [] };
  const [farms, persons, structures, projects] = await Promise.all([
    searchFarms({ q: term, limit, includeInactive: true }),
    searchPersons({ q: term, limit }),
    searchStructures(term, limit),
    searchProjects(term, limit),
  ]);
  return {
    farms: farms.items.map((f) => ({ id: f.id, name: f.name, city: f.city, department: f.department, status: f.status, contacts: f.contacts })),
    persons: persons.map((p) => ({
      id: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      email: p.email,
      city: p.city,
      isAdvisor: p.isAdvisor,
      status: p.status,
      farms: [...p.farms, ...p.advisedFarms].map((f) => f.name),
    })),
    structures: structures.map((s) => ({ id: s.id, name: s.name, city: s.city, personCount: s.personCount, farmCount: s.farmCount })),
    projects: projects.map((p) => ({ id: p.id, name: p.name, farmCount: p.farmCount, personCount: p.personCount })),
  };
}
