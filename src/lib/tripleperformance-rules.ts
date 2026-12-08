/**
 * Projets Triple Performance (règles pures, testées) : pour les fermes ayant des liens vers le wiki, les projets
 * viennent uniquement de l'attribut « A été créé dans le cadre du projet » de leurs pages.
 */
import { tripleperformanceTitle } from "./link-rules";

/** Titre de page comparable : MediaWiki met la première lettre en majuscule et confond espaces et « _ » */
export function normalizePageTitle(title: string): string {
  const t = title.normalize("NFC").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Clé de rapprochement d'un nom de projet : casse, accents, ponctuation et espaces ignorés (« SOL Couvert » = « Sol couvert ») */
export function projectKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Valeur de l'attribut → nom de projet : « Catégorie:Fiches DEPHY » devient « Fiches DEPHY » ; une valeur d'un autre
 * espace de noms (« Structure:Ver de Terre Production ») n'est pas un projet : null.
 */
export function projectNameFromAttribute(value: string): string | null {
  const v = value.trim();
  const ns = v.match(/^([^:]+):\s*(.+)$/);
  if (!ns) return v || null;
  return /^cat[ée]gorie$/i.test(ns[1]!.trim()) ? ns[2]!.trim() : null;
}

export type CrmProject = { id: number; name: string };
export type FarmWithPages = { id: number; name: string; urls: string[]; projects: CrmProject[] };

export type RealignmentPlan = {
  /** Projets du wiki sans projet de même nom dans le CRM : à créer */
  createProjects: string[];
  /** Projets du CRM qui existent aussi dans le wiki (les seuls que le réalignement retire) */
  tripleperformanceProjects: CrmProject[];
  farms: {
    farmId: number;
    name: string;
    /** Projets du wiki retirés car aucune page de la ferme n'a été créée dans leur cadre */
    remove: CrmProject[];
    /** Projets à rattacher : projet existant du CRM, ou nom d'un projet à créer */
    add: (CrmProject | { name: string })[];
  }[];
};

/**
 * Réalignement : on retire aux fermes ayant des liens Triple Performance tous les projets qui existent dans le wiki
 * (Sol Couvert, mais pas AF4EU), puis on rattache chaque ferme aux projets indiqués par l'attribut de ses pages, en
 * créant les projets manquants. Calculé comme un écart : une ferme déjà conforme n'est pas modifiée.
 */
export function planRealignment(farms: FarmWithPages[], attribute: Map<string, string[]>, crmProjects: CrmProject[]): RealignmentPlan {
  const crmByKey = new Map(crmProjects.map((p) => [projectKey(p.name), p]));
  // Tous les projets du wiki (pas seulement ceux des fermes du CRM), dédoublonnés par clé
  const wikiByKey = new Map<string, string>();
  for (const values of attribute.values()) {
    for (const v of values) {
      const name = projectNameFromAttribute(v);
      if (name && !wikiByKey.has(projectKey(name))) wikiByKey.set(projectKey(name), name);
    }
  }
  const tripleperformanceProjects = crmProjects.filter((p) => wikiByKey.has(projectKey(p.name)));
  const createKeys = new Set<string>();
  const plan: RealignmentPlan["farms"] = [];
  for (const farm of farms) {
    const titles = new Set(farm.urls.map(tripleperformanceTitle).filter((t): t is string => !!t).map(normalizePageTitle));
    const wanted = new Set<string>();
    for (const title of titles) {
      for (const v of attribute.get(title) ?? []) {
        const name = projectNameFromAttribute(v);
        if (name) wanted.add(projectKey(name));
      }
    }
    const current = new Map(farm.projects.map((p) => [projectKey(p.name), p]));
    const remove = farm.projects.filter((p) => wikiByKey.has(projectKey(p.name)) && !wanted.has(projectKey(p.name)));
    const add: (CrmProject | { name: string })[] = [];
    for (const key of wanted) {
      if (current.has(key)) continue;
      const crm = crmByKey.get(key);
      if (crm) add.push(crm);
      else {
        createKeys.add(key);
        add.push({ name: wikiByKey.get(key)! });
      }
    }
    if (remove.length || add.length) plan.push({ farmId: farm.id, name: farm.name, remove, add });
  }
  return { createProjects: [...createKeys].map((k) => wikiByKey.get(k)!), tripleperformanceProjects, farms: plan };
}
