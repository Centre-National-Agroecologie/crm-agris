/**
 * Serveur MCP : permet à Claude de lire, chercher, créer et mettre à jour des fiches.
 * Exposé en HTTP "streamable" (sans état) sur /mcp, authentifié par jeton d'API personnel
 * (en-tête `Authorization: Bearer <jeton>`, jetons créés depuis la page /compte).
 *
 * Ajouter un outil : un `server.registerTool(...)` qui appelle le service métier de src/lib.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens, tagCategories, users, type User } from "@/db/schema";
import { sha256 } from "./auth";
import { createFarm, farmCreateSchema, farmUpdateSchema, getFarm, searchFarms, suggestTags, updateFarm } from "./farms";
import { geocode } from "./geocode";
import { recordEvent } from "./history";
import { historyKinds, historySubjectTypes } from "@/db/schema";
import { createPerson, getPerson, linkPersonToFarm, personCreateSchema, personUpdateSchema, searchPersons, unlinkPersonFromFarm, updatePerson } from "./persons";
import { searchAdvisors } from "./advisors";
import { createStructure, getStructure, searchStructures, structureCreateSchema, structureUpdateSchema, updateStructure } from "./structures";
import { structureTypes } from "@/db/schema";
import { createProject, getProject, projectUpdateSchema, searchProjects, updateProject } from "./projects";
import { globalSearch } from "./search";
import { importFarms, importSchema } from "./import";
import { dismissDuplicate, listDuplicateCandidates, MERGEABLE_FIELDS, mergeFarms } from "./dedup";

/** Consignes envoyées à tout client MCP à la connexion */
const INSTRUCTIONS = `CRM des agriculteurs, conseillers et structures du Centre National d'Agroécologie.

Modèle : une FERME (exploitation) a des CONTACTS (agriculteurs) et des CONSEILLERS en lien. Agriculteurs et conseillers
sont des PERSONNES (même table ; un conseiller peut être agriculteur). Les ateliers (OTEX), cultures, leviers, matériel,
élevages et sols sont des TAGS par catégorie. Toute écriture est tracée dans l'historique avec l'utilisateur.

Règles :
- Avant de créer une ferme ou une personne, chercher si elle existe (search_farms, search_persons par nom, email, téléphone).
  En cas de doute sur un doublon, demander à l'utilisateur plutôt que créer.
- Réutiliser le vocabulaire existant : list_tags avant de créer un nouveau tag ; ne créer un tag que s'il n'existe pas d'équivalent.
- Toujours remplir sourceNote (d'où vient l'information : fichier, mail, réunion, personne) et occurredAt si la date est connue.
- Géocoder les adresses (geocode_address) et regarder "reliable", "precision" et "warning" de chaque résultat :
  si reliable est false, ne pas utiliser le point ; si precision vaut "commune", le point est approximatif.
  Si seul le département est connu, renseigner department sans lat/lng.
- Ne jamais inventer de données (téléphone, email, nom de ferme) : laisser vide ce qui est inconnu.
- Toute information supposée, déduite ou approximative (nom de ferme provisoire, nom déduit d'un email, point au centre
  de la commune, lien supposé, orthographe incertaine) va dans reviewNote, qui marque la fiche « à vérifier ».
  La description reste réservée à la présentation de la ferme.
- Coordonnées propres à la ferme (email ou téléphone du GAEC/de l'EARL) : champs email/phone de la ferme ; celles d'une
  personne : sur le contact. Plusieurs associés peuvent partager un email : ne le mettre que sur la ferme dans ce cas.
- Pour les conseillers, renseigner la localisation (city, department, lat/lng) et les thématiques (tags) dans create_person.
- Pour importer plusieurs fermes (fichier, liste), utiliser import_farms : d'abord en dryRun (défaut) pour présenter
  le plan et les doublons possibles à l'utilisateur, puis avec dryRun: false après validation.
- Une ferme ou personne au statut do_not_contact ne doit pas être proposée pour une sollicitation.`;

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

export async function userFromApiToken(authorization: string | null): Promise<User | null> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const hash = await sha256(token);
  const [row] = await db
    .select({ user: users, tokenId: apiTokens.id })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hash), isNull(apiTokens.revokedAt)));
  if (!row) return null;
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.tokenId));
  return row.user;
}

export function buildMcpServer(user: User) {
  const server = new McpServer({ name: "crm-agris", version: "0.2.0" }, { instructions: INSTRUCTIONS });
  const ctx = { authorId: user.id, origin: "mcp" };

  server.registerTool(
    "search_farms",
    {
      description:
        "Recherche multicritère de fermes (texte libre sur nom de ferme, commune, description, nom/email des agriculteurs ; filtres par tags et départements). Renvoie une page de résultats.",
      inputSchema: {
        q: z.string().optional(),
        tagIds: z.array(z.number().int()).optional().describe("La ferme doit avoir tous ces tags (voir list_tags)"),
        departments: z.array(z.string()).optional().describe('Codes département, ex. ["35", "2A"]'),
        missing: z.array(z.enum(["address", "gps", "phone", "email", "contact", "description"])).optional().describe("Fermes auxquelles il manque ces infos"),
        missingAny: z.boolean().optional().describe("Avec missing : il manque au moins une des infos (par défaut : toutes)"),
        toReview: z.boolean().optional().describe("Uniquement les fiches marquées à vérifier (reviewNote)"),
        includeInactive: z.boolean().optional(),
        offset: z.number().int().optional(),
        limit: z.number().int().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => json(await searchFarms(args)),
  );

  server.registerTool(
    "get_farm",
    { description: "Fiche complète d'une ferme : contacts, conseillers, structures, tags, liens, projets, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
    async ({ id }) => json((await getFarm(id)) ?? { error: `Ferme #${id} introuvable` }),
  );

  server.registerTool(
    "list_tags",
    {
      description: "Cherche dans les vocabulaires (ateliers/OTEX, cultures, leviers, matériel, élevages, sols) pour obtenir des ids de tags. Sans catégorie, cherche dans tous.",
      inputSchema: { category: z.enum(tagCategories).optional(), q: z.string().default("") },
      annotations: { readOnlyHint: true },
    },
    async ({ category, q }) => json(await suggestTags(category, q, 50)),
  );

  server.registerTool(
    "geocode_address",
    {
      description:
        "Géocode une adresse française. Chaque résultat donne l'adresse normalisée, le code postal, la commune, lat/lng, la précision (adresse, rue, lieu-dit, commune) et reliable/warning : un résultat non fiable ne doit pas être utilisé tel quel.",
      inputSchema: { query: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => json(await geocode(query)),
  );

  server.registerTool(
    "create_farm",
    {
      description:
        "Crée une fiche ferme avec ses contacts. Vérifier d'abord avec search_farms qu'elle n'existe pas. Géocoder l'adresse avec geocode_address pour remplir lat/lng/postalCode/city. Indiquer dans sourceNote d'où vient l'information.",
      inputSchema: farmCreateSchema.shape,
    },
    async (args) => {
      const id = await createFarm(args, ctx);
      return json({ id, url: `${process.env.APP_URL}/fermes/${id}` });
    },
  );

  server.registerTool(
    "update_farm",
    {
      description:
        "Met à jour les champs d'une ferme ; ajoute ou retire des tags, liens, projets et structures. Une chaîne vide efface un champ (reviewNote vide = fiche vérifiée). La modification est tracée dans l'historique (note facultative).",
      inputSchema: { id: z.number().int(), note: z.string().optional(), ...farmUpdateSchema.shape },
    },
    async ({ id, note, ...fields }) => json(await updateFarm(id, fields, { ...ctx, note })),
  );

  server.registerTool(
    "add_history_event",
    {
      description: "Ajoute une interaction (note, appel, email, rencontre, visite) dans l'historique d'une ou plusieurs fiches.",
      inputSchema: {
        subjects: z.array(z.object({ type: z.enum(historySubjectTypes), id: z.number().int() })).min(1),
        kind: z.enum(historyKinds).default("note"),
        text: z.string(),
        occurredAt: z.iso.datetime().optional().describe("Date ISO de l'interaction, par défaut maintenant"),
      },
    },
    async ({ subjects, kind, text, occurredAt }) =>
      json({ id: await recordEvent({ subjects, kind, text, ...ctx, occurredAt: occurredAt ? new Date(occurredAt) : undefined }) }),
  );

  server.registerTool(
    "search_persons",
    {
      description:
        "Cherche des personnes (agriculteurs et conseillers) par nom, prénom, email ou téléphone. Renvoie aussi leurs fermes (contact) et fermes suivies (conseiller).",
      inputSchema: {
        q: z.string().optional(),
        isAdvisor: z.boolean().optional().describe("true : conseillers uniquement"),
        tagIds: z.array(z.number().int()).optional().describe("La personne doit avoir tous ces tags (thématiques, voir list_tags)"),
        departments: z.array(z.string()).optional(),
        toReview: z.boolean().optional().describe("Uniquement les fiches marquées à vérifier"),
        limit: z.number().int().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => json(await searchPersons(args)),
  );

  server.registerTool(
    "get_person",
    { description: "Fiche complète d'une personne : fermes, fermes suivies, structures, projets, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
    async ({ id }) => json((await getPerson(id)) ?? { error: `Personne #${id} introuvable` }),
  );

  server.registerTool(
    "create_person",
    {
      description:
        "Crée une personne sans ferme (typiquement un conseiller), avec ses structures et projets. Si une personne de même nom a le même email ou téléphone, elle est complétée au lieu d'être dupliquée (existing: true). Pour un agriculteur, préférer create_farm avec contacts.",
      inputSchema: personCreateSchema.shape,
    },
    async (args) => json(await createPerson(args, ctx)),
  );

  server.registerTool(
    "update_person",
    { description: "Met à jour une personne (coordonnées, statut do_not_contact, accord HubSpot…). Tracé dans l'historique.", inputSchema: { id: z.number().int(), note: z.string().optional(), ...personUpdateSchema.shape } },
    async ({ id, note, ...fields }) => json(await updatePerson(id, fields, { ...ctx, note })),
  );

  server.registerTool(
    "link_person_to_farm",
    {
      description: "Lie une personne existante à une ferme existante : comme contact (agriculteur de la ferme) ou comme conseiller en lien.",
      inputSchema: {
        personId: z.number().int(),
        farmId: z.number().int(),
        as: z.enum(["contact", "advisor"]),
        role: z.string().optional().describe("Ex. : associé, salarié, technicien bovin…"),
        note: z.string().optional(),
      },
    },
    async (args) => {
      await linkPersonToFarm(args, ctx);
      return json({ ok: true });
    },
  );

  server.registerTool(
    "unlink_person_from_farm",
    {
      description: "Retire le lien entre une personne et une ferme (contact ou conseiller). La personne n'est pas supprimée.",
      inputSchema: { personId: z.number().int(), farmId: z.number().int(), as: z.enum(["contact", "advisor"]), note: z.string().optional() },
    },
    async (args) => {
      await unlinkPersonFromFarm(args, ctx);
      return json({ ok: true });
    },
  );

  server.registerTool(
    "list_structures",
    {
      description: "Cherche des structures (lycées agricoles, chambres, instituts, CFPPA, réseaux…) par nom ou commune, avec le nombre de personnes et de fermes rattachées.",
      inputSchema: { q: z.string().optional(), type: z.enum(structureTypes).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ q, type }) => json(await searchStructures(q, 50, type)),
  );

  server.registerTool(
    "get_structure",
    { description: "Fiche d'une structure : personnes et fermes rattachées, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
    async ({ id }) => json((await getStructure(id)) ?? { error: `Structure #${id} introuvable` }),
  );

  server.registerTool(
    "create_structure",
    {
      description: "Crée une structure (renvoie l'existante si le nom existe déjà : vérifier d'abord avec list_structures). Rattacher ensuite des personnes/fermes avec update_structure.",
      inputSchema: { note: z.string().optional().describe("D'où vient l'information"), ...structureCreateSchema.shape },
    },
    async ({ note, ...args }) => {
      const res = await createStructure(args, { ...ctx, note });
      return json({ ...res, url: `${process.env.APP_URL}/structures/${res.id}` });
    },
  );

  server.registerTool(
    "update_structure",
    {
      description:
        "Met à jour une structure et rattache/détache des personnes (addPersonIds/removePersonIds) et des fermes (addFarmIds/removeFarmIds). Chaîne vide = champ effacé. Tracé dans l'historique de la structure et des fiches concernées.",
      inputSchema: { id: z.number().int(), note: z.string().optional(), ...structureUpdateSchema.shape },
    },
    async ({ id, note, ...fields }) => json(await updateStructure(id, fields, { ...ctx, note })),
  );

  server.registerTool(
    "search_advisors",
    {
      description:
        "Recherche multicritère de conseillers : texte (nom, email, structure, commune), thématiques (tagIds), structures, départements (du conseiller OU d'une ferme qu'il suit), farmTagIds (suit au moins une ferme ayant tous ces tags, ex. maraîchage). Renvoie le nombre de fermes suivies et la date de dernière interaction.",
      inputSchema: {
        q: z.string().optional(),
        tagIds: z.array(z.number().int()).optional(),
        structureIds: z.array(z.number().int()).optional(),
        departments: z.array(z.string()).optional(),
        farmTagIds: z.array(z.number().int()).optional(),
        toReview: z.boolean().optional(),
        includeInactive: z.boolean().optional(),
        offset: z.number().int().optional(),
        limit: z.number().int().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => json(await searchAdvisors(args)),
  );

  server.registerTool(
    "find_duplicate_farms",
    {
      description:
        "Paires de fermes qui semblent être des doublons (même téléphone, email, nom ou lieu), avec le détail des deux fiches. Les paires déjà déclarées distinctes ne sont pas proposées.",
      inputSchema: { limit: z.number().int().max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => json(await listDuplicateCandidates(limit ?? 20)),
  );

  server.registerTool(
    "merge_farms",
    {
      description:
        "Fusionne removeId dans keepId (irréversible depuis l'outil : faire valider la paire et les valeurs gardées par l'utilisateur). Pour chaque champ, choices indique la valeur gardée : \"keep\" (ferme conservée) ou \"other\" ; par défaut celle de la ferme conservée, ou de l'autre si elle est vide. Contacts, tags, liens, projets, structures et historique sont réunis.",
      inputSchema: {
        keepId: z.number().int(),
        removeId: z.number().int(),
        choices: z.partialRecord(z.enum(MERGEABLE_FIELDS), z.enum(["keep", "other"])).optional(),
      },
      annotations: { destructiveHint: true },
    },
    async ({ keepId, removeId, choices }) => {
      await mergeFarms(keepId, removeId, choices ?? {}, ctx);
      return json({ merged: true, url: `${process.env.APP_URL}/fermes/${keepId}` });
    },
  );

  server.registerTool(
    "mark_farms_distinct",
    {
      description: "Indique que deux fermes proposées comme doublons sont bien différentes : la paire ne sera plus proposée.",
      inputSchema: { farmIdA: z.number().int(), farmIdB: z.number().int() },
    },
    async ({ farmIdA, farmIdB }) => {
      await dismissDuplicate(farmIdA, farmIdB, ctx);
      return json({ ok: true });
    },
  );

  server.registerTool(
    "list_projects",
    {
      description: "Liste les projets (filtre facultatif sur le nom ou la description), avec le nombre de fermes et de personnes.",
      inputSchema: { q: z.string().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ q }) => json(await searchProjects(q, 200)),
  );

  server.registerTool(
    "get_project",
    { description: "Fiche d'un projet : fermes et personnes participantes, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
    async ({ id }) => json((await getProject(id)) ?? { error: `Projet #${id} introuvable` }),
  );

  server.registerTool(
    "add_to_project",
    {
      description: "Rattache des fermes et/ou des personnes à un projet (id ou nom ; créé s'il n'existe pas). Tracé dans l'historique du projet et des fiches.",
      inputSchema: {
        project: z.union([z.number().int(), z.string().min(1)]),
        farmIds: z.array(z.number().int()).default([]),
        personIds: z.array(z.number().int()).default([]),
        note: z.string().optional(),
      },
    },
    async ({ project, farmIds, personIds, note }) => {
      const projectId = typeof project === "number" ? project : (await createProject({ name: project }, { ...ctx, note })).id;
      await updateProject(projectId, { addFarmIds: farmIds, addPersonIds: personIds }, { ...ctx, note });
      return json({ projectId, url: `${process.env.APP_URL}/projets/${projectId}` });
    },
  );

  server.registerTool(
    "update_project",
    {
      description:
        "Modifie un projet (nom, description, dates AAAA-MM-JJ ; chaîne vide = effacer) et ajoute/retire des fermes et des personnes. Tracé dans l'historique.",
      inputSchema: { id: z.number().int(), note: z.string().optional(), ...projectUpdateSchema.shape },
    },
    async ({ id, note, ...fields }) => json(await updateProject(id, fields, { ...ctx, note })),
  );

  server.registerTool(
    "search_all",
    {
      description: "Recherche rapide partout (fermes, personnes, structures, projets) par nom, email, téléphone, commune. Pratique pour retrouver une fiche quand on ne sait pas de quel type elle est.",
      inputSchema: { q: z.string().min(2), limit: z.number().int().max(50).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ q, limit }) => json(await globalSearch(q, limit ?? 10)),
  );

  server.registerTool(
    "import_farms",
    {
      description:
        "Import groupé de fermes (jusqu'à 500). Pour chaque fiche : recherche de doublons en base et dans le lot (téléphone, email, nom, GPS), contacts déjà connus, puis création. dryRun (défaut true) n'écrit rien et renvoie le plan à présenter à l'utilisateur ; relancer avec dryRun: false après validation. Les fiches ressemblant à une ferme existante sont ignorées sauf onDuplicate: \"create\" ; pour compléter une ferme existante, utiliser update_farm.",
      inputSchema: importSchema.shape,
    },
    async (args) => json(await importFarms(args, ctx)),
  );

  return server;
}
