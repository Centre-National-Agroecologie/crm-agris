/**
 * Serveur MCP : permet à Claude de lire, chercher, créer et mettre à jour des fiches.
 * Exposé en HTTP "streamable" (sans état) sur /mcp, authentifié par jeton d'API personnel
 * (en-tête `Authorization: Bearer <jeton>`, jetons créés depuis la page /compte).
 *
 * Ajouter un outil : un `server.registerTool(...)` qui appelle le service métier de src/lib.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens, tagCategories, users, type User } from "@/db/schema";
import { sha256 } from "./auth";
import { createFarm, farmCreateSchema, farmUpdateSchema, getFarm, searchFarms, suggestTags, updateFarm } from "./farms";
import { geocode } from "./geocode";
import { normalizeCountry } from "./countries";
import { recordEvent } from "./history";
import { historySubjectTypes, interactionKinds, linkKinds } from "@/db/schema";
import { createPerson, getPerson, linkPersonToFarm, personCreateSchema, personUpdateSchema, searchPersons, unlinkPersonFromFarm, updatePerson } from "./persons";
import { searchPersons as searchPeople } from "./person-search";
import { createStructure, getStructure, searchStructures, structureCreateSchema, structureUpdateSchema, updateStructure } from "./structures";
import { structureTypes } from "@/db/schema";
import { createProject, getProject, projectUpdateSchema, searchProjects, updateProject } from "./projects";
import { globalSearch } from "./search";
import { importFarms, importSchema } from "./import";
import { dismissDuplicate, listDuplicateCandidates, MERGEABLE_FIELDS, mergeFarms, mergePersons } from "./dedup";
import { deleteFarm, deletePerson } from "./delete";

/** Consignes envoyées à tout client MCP à la connexion */
const INSTRUCTIONS = `CRM des agriculteurs, conseillers et structures du Centre National d'Agroécologie.

Modèle : une FERME (exploitation) a des CONTACTS (agriculteurs) et des CONSEILLERS en lien. Agriculteurs et conseillers
sont des PERSONNES (même table ; un conseiller peut être agriculteur). Dans l'interface, les conseillers
sont appelés « personnes relais » (isAdvisor, search_advisors). Les ateliers (OTEX), cultures, leviers,
élevages, sols et labels sont des TAGS par catégorie. Le parc matériel n'est PAS un tag : c'est un texte libre (equipment). Toute écriture est tracée dans l'historique avec l'utilisateur.

Règles :
- Avant de créer une ferme ou une personne, chercher si elle existe (search_farms, search_persons par nom, email, téléphone).
  En cas de doute sur un doublon, demander à l'utilisateur plutôt que créer.
- Réutiliser le vocabulaire existant : list_tags avant de créer un nouveau tag ; ne créer un tag que s'il n'existe pas d'équivalent.
- Parc matériel (champ equipment de la ferme) : un matériel par ligne, au plus près de ce que dit la source, avec la
  marque, le modèle et les précisions utiles (largeur, en propre / CUMA / copropriété), ex. « Semoir Amazone Condor 12 m
  à dents (copropriété) », « Herse à paille Bugnot 9 m (CUMA) ». Ne pas généraliser (« Semoir », « Herse ») : on
  cherche des fermes ayant un matériel très précis pour le documenter. update_farm remplace tout le texte : relire la
  fiche (get_farm) et ajouter les nouvelles lignes à l'existant. Pour trouver un matériel : search_farms avec q.
- Toujours remplir sourceNote (d'où vient l'information : fichier, mail, réunion, personne) et occurredAt si la date est connue.
- Le CRM n'est pas limité à la France : ferme, personne ou structure peuvent être dans n'importe quel pays.
  country = code ISO (FR par défaut : le préciser pour toute fiche hors de France, ex. BE, CH, MA, SN, CA).
  department ne s'emploie qu'en France ; ailleurs, region = région, province ou État en texte libre (« Wallonie »,
  « Province de Luxembourg », « Québec »). Téléphones étrangers : de préférence au format international (+32 …).
- Localisation : toute fiche doit avoir un point, même approximatif, pour la recherche par la carte. Si lat/lng ne
  sont pas fournis, le serveur les calcule à partir de ce qui est connu (adresse, commune, code postal, sinon chef-lieu
  du département ; hors de France : commune, puis région, puis pays) et enregistre la précision (geoPrecision),
  affichée sur la fiche. Renseigner donc au moins city/postalCode/department (ou city/region/country), même sans
  adresse exacte. Pour une adresse précise, geocode_address (avec country hors de France) puis passer lat/lng ET
  geoPrecision (= precision du résultat) ; si reliable est false, ne pas passer le point (le serveur se rabat sur la
  commune ou le département). Un point approximatif ne justifie pas un reviewNote.
- Ne jamais inventer de données (téléphone, email, nom de ferme) : laisser vide ce qui est inconnu.
- Toute information supposée, déduite ou approximative (nom de ferme provisoire, nom déduit d'un email, lien supposé, orthographe incertaine) va dans reviewNote, qui marque la fiche « à vérifier ».
  La description reste réservée à la présentation (de la ferme, de la personne, du projet, de la structure).
- Coordonnées propres à la ferme (email ou téléphone du GAEC/de l'EARL) : champs email/phone de la ferme ; celles d'une
  personne : sur le contact. Plusieurs associés peuvent partager un email : ne le mettre que sur la ferme dans ce cas.
- Pour les conseillers, renseigner la localisation (city, department ou region/country, lat/lng) et les thématiques (tags) dans create_person.
  Un agriculteur sans adresse propre est placé automatiquement au point de sa ferme (geoPrecision « ferme ») : inutile de recopier l'adresse de la ferme sur la personne.
- Pour importer plusieurs fermes (fichier, liste), utiliser import_farms : d'abord en dryRun (défaut) pour présenter
  le plan et les doublons possibles à l'utilisateur, puis avec dryRun: false après validation.
- Une ferme ou personne au statut do_not_contact ne doit pas être proposée pour une sollicitation.
- Procédure de contact (contactProcedure, ferme et personne) : comment la joindre (intermédiaire, horaires, canal
  préféré). La rappeler quand on propose de contacter une fiche ; la compléter (update_farm, update_person) quand
  l'utilisateur en donne une.
- Suppression (delete_farm, delete_person) : définitive, UNIQUEMENT sur demande explicite de l'utilisateur pour cette
  fiche précise, après lui avoir rappelé ce qui sera effacé. Un doublon se traite par merge_farms (rien n'est perdu) ;
  une ferme qui n'existe plus ou une personne à ne plus solliciter, par le statut do_not_contact.`;

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

export async function userFromApiToken(authorization: string | null): Promise<User | null> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const hash = await sha256(token);
  const [row] = await db
    .select({ user: users, tokenId: apiTokens.id })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(
      and(
        eq(apiTokens.tokenHash, hash),
        isNull(apiTokens.revokedAt),
        // Jetons OAuth : une heure, renouvelés par le client ; jetons créés sur /compte : sans expiration
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, new Date())),
      ),
    );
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
        "Recherche multicritère de fermes (texte libre, accents ignorés, sur nom de ferme, commune, description, parc matériel (ex. « Condor » ou « semoir Amazone »), particularités, historique des interactions et nom/email des agriculteurs ; filtres par tags, départements, projets et liens). Renvoie une page de résultats avec les projets de chaque ferme (et ses liens avec withLinks) ; match donne l'extrait du parc matériel, des particularités ou de l'historique quand c'est là que le texte a été trouvé.",
      inputSchema: {
        q: z.string().optional(),
        tagIds: z.array(z.number().int()).optional().describe("La ferme doit avoir tous ces tags (voir list_tags)"),
        departments: z.array(z.string()).optional().describe('Codes département (France), ex. ["35", "2A"]'),
        countries: z.array(z.string()).optional().describe('Pays (codes ISO), ex. ["BE", "CH"]'),
        bbox: z.array(z.number()).length(4).optional().describe("Zone géographique [sud, ouest, nord, est] en degrés décimaux (lat/lng)"),
        missing: z.array(z.enum(["address", "gps", "phone", "email", "contact", "description"])).optional().describe("Fermes auxquelles il manque ces infos"),
        missingAny: z.boolean().optional().describe("Avec missing : il manque au moins une des infos (par défaut : toutes)"),
        toReview: z.boolean().optional().describe("Uniquement les fiches marquées à vérifier (reviewNote)"),
        projectIds: z.array(z.number().int()).optional().describe("Fermes rattachées à l'un de ces projets (voir list_projects)"),
        linkKinds: z.array(z.enum(linkKinds)).optional().describe('Fermes ayant au moins un lien de ce type, ex. ["triple_performance"]'),
        linkUrl: z.string().optional().describe("Fermes ayant un lien dont l'URL contient ce texte (ex. un titre de page Triple Performance)"),
        withLinks: z.boolean().optional().describe("Renvoyer aussi les liens de chaque ferme (id, url, kind, title)"),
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
      description: "Cherche dans les vocabulaires (ateliers/OTEX, cultures, leviers, élevages, sols, labels et cahiers des charges) pour obtenir des ids de tags. Le parc matériel n'est pas un vocabulaire : texte libre equipment de la ferme. Sans catégorie, cherche dans tous.",
      inputSchema: { category: z.enum(tagCategories).optional(), q: z.string().default("") },
      annotations: { readOnlyHint: true },
    },
    async ({ category, q }) => json(await suggestTags(category, q, 50)),
  );

  server.registerTool(
    "geocode_address",
    {
      description:
        "Géocode une adresse (France par défaut ; country pour un autre pays : base OpenStreetMap). Chaque résultat donne l'adresse normalisée, le code postal, la commune, la région (hors de France), lat/lng, la précision (adresse, rue, lieu-dit, commune, region, pays) et reliable/warning : un résultat non fiable ne doit pas être utilisé tel quel.",
      inputSchema: { query: z.string(), country: z.string().optional().describe("Code pays ISO (BE, CH…) ; France par défaut") },
      annotations: { readOnlyHint: true },
    },
    async ({ query, country }) => json(await geocode(query, 5, { country: normalizeCountry(country) ?? undefined })),
  );

  server.registerTool(
    "create_farm",
    {
      description:
        "Crée une fiche ferme avec ses contacts. Vérifier d'abord avec search_farms qu'elle n'existe pas. Géocoder l'adresse avec geocode_address pour remplir lat/lng/geoPrecision/postalCode/city ; sans point, il est calculé à partir de la commune ou du département. Indiquer dans sourceNote d'où vient l'information.",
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
        "Met à jour les champs d'une ferme ; ajoute ou retire des tags, liens, projets et structures. Une chaîne vide efface un champ (reviewNote vide = fiche vérifiée). Les champs texte (equipment, particularities…) sont remplacés en entier : pour compléter le parc matériel, reprendre le texte actuel (get_farm) et y ajouter les lignes. projectNotes : commentaire sur la participation de la ferme à l'un de ses projets. La modification est tracée dans l'historique (note facultative).",
      inputSchema: { id: z.number().int(), note: z.string().optional(), ...farmUpdateSchema.shape },
    },
    async ({ id, note, ...fields }) => json(await updateFarm(id, fields, { ...ctx, note })),
  );

  server.registerTool(
    "add_history_event",
    {
      description: "Ajoute une interaction (note, appel, email, rencontre, visite) dans l'historique d'interaction d'une ou plusieurs fiches. Les modifications d'une fiche sont tracées d'elles-mêmes (historique de modification) : passer le commentaire dans le paramètre note de update_farm / update_person.",
      inputSchema: {
        subjects: z.array(z.object({ type: z.enum(historySubjectTypes), id: z.number().int() })).min(1),
        kind: z.enum(interactionKinds).default("note"),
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
        "Cherche des personnes (agriculteurs et conseillers) par nom, prénom, email, téléphone, fonction, présentation, notes ou historique des interactions (accents ignorés). Renvoie aussi leurs fermes (contact) et fermes suivies (conseiller) ; match donne l'extrait trouvé quand ce n'est ni le nom ni l'email.",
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
    { description: "Fiche complète d'une personne : fermes, fermes suivies, structures, liens, projets, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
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
    { description: "Met à jour une personne (coordonnées, statut do_not_contact, liens…). Liens : addLinks [{url}] suffit (titre, illustration et type sont lus sur la page), ex. sa page Triple Performance « Utilisateur:Prénom_Nom ». Tracé dans l'historique.", inputSchema: { id: z.number().int(), note: z.string().optional(), ...personUpdateSchema.shape } },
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
        "Recherche multicritère de conseillers (ou d'agriculteurs avec roles: [\"farmer\"], ou des deux) : texte (nom, email, structure, commune), thématiques (tagIds), structures, départements (de la personne OU d'une ferme qu'elle suit ou dont elle est contact), farmTagIds (suit ou est contact d'au moins une ferme ayant tous ces tags, ex. maraîchage). Renvoie le nombre de fermes suivies, de fermes dont la personne est contact, et la date de dernière interaction.",
      inputSchema: {
        roles: z.array(z.enum(["advisor", "farmer"])).optional().describe("Par défaut [\"advisor\"] ; [\"farmer\"] pour les agriculteurs, les deux pour toutes les personnes ayant l'un des rôles"),
        q: z.string().optional(),
        tagIds: z.array(z.number().int()).optional(),
        structureIds: z.array(z.number().int()).optional(),
        departments: z.array(z.string()).optional(),
        countries: z.array(z.string()).optional().describe('Pays (codes ISO), ex. ["BE"]'),
        farmTagIds: z.array(z.number().int()).optional(),
        bbox: z.array(z.number()).length(4).optional().describe("Zone géographique [sud, ouest, nord, est] en degrés décimaux (lat/lng)"),
        toReview: z.boolean().optional(),
        includeInactive: z.boolean().optional(),
        offset: z.number().int().optional(),
        limit: z.number().int().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => json(await searchPeople({ ...args, roles: args.roles ?? ["advisor"] })),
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

  const deleteInput = {
    id: z.number().int(),
    /** Garde-fou : doit valoir true, après confirmation de l'utilisateur */
    confirm: z.literal(true).describe("true uniquement après confirmation explicite de l'utilisateur pour cette fiche"),
    note: z.string().optional().describe("Motif (doublon, demande d'effacement…), noté dans l'historique des fiches liées"),
  };
  server.registerTool(
    "delete_farm",
    {
      description:
        "Supprime DÉFINITIVEMENT une ferme : fiche, tags, liens, projets, fiches fusionnées dans celle-ci et historique propre (les événements partagés avec d'autres fiches restent). Les personnes sont conservées ; la suppression est notée dans l'historique des fiches liées. Uniquement sur demande explicite de l'utilisateur. Pour un doublon, préférer merge_farms ; pour une ferme qui n'existe plus, update_farm status do_not_contact.",
      inputSchema: deleteInput,
    },
    async ({ id, note }) => json(await deleteFarm(id, { ...ctx, note })),
  );
  server.registerTool(
    "delete_person",
    {
      description:
        "Supprime DÉFINITIVEMENT une personne (agriculteur ou conseiller) : fiche, coordonnées, liens et historique propre (les événements partagés restent). Ses fermes sont conservées ; la suppression est notée dans leur historique. Uniquement sur demande explicite de l'utilisateur (ex. demande d'effacement). Pour une personne à ne plus solliciter, préférer update_person status do_not_contact.",
      inputSchema: deleteInput,
    },
    async ({ id, note }) => json(await deletePerson(id, { ...ctx, note })),
  );

  server.registerTool(
    "merge_farms",
    {
      description:
        "Fusionne removeId dans keepId (irréversible depuis l'outil : faire valider la paire et les valeurs gardées par l'utilisateur). Pour chaque champ, choices indique la valeur gardée : \"keep\" (ferme conservée) ou \"other\" ; par défaut celle de la ferme conservée, ou de l'autre si elle est vide. Contacts, tags, liens, projets, structures et historique sont réunis ; un même agriculteur présent sur les deux fermes (même nom et prénom, coordonnées compatibles) n'a plus qu'une fiche.",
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
    "merge_persons",
    {
      description:
        "Fusionne deux fiches d'une même personne : removeId est réuni dans keepId (fermes, conseils, structures, tags, projets, liens, historique), ses informations complètent les champs vides de keepId, puis la fiche removeId est supprimée. Irréversible : faire valider par l'utilisateur. Les homonymes d'une même ferme sont fusionnés automatiquement par merge_farms.",
      inputSchema: { keepId: z.number().int(), removeId: z.number().int() },
      annotations: { destructiveHint: true },
    },
    async ({ keepId, removeId }) => {
      await mergePersons(keepId, removeId, ctx);
      return json({ merged: true, url: `${process.env.APP_URL}/personnes/${keepId}` });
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
    { description: "Fiche d'un projet : liens (page Triple Performance, Google Drive…), fermes et personnes participantes, historique.", inputSchema: { id: z.number().int() }, annotations: { readOnlyHint: true } },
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
        "Modifie un projet (nom, description, dates AAAA-MM-JJ ; chaîne vide = effacer), ajoute/retire des fermes, des personnes et des liens. Liens : addLinks [{url}] suffit pour une page publique (titre et illustration lus sur la page) ; pour un dossier ou document Google Drive (page privée), donner aussi label (titre affiché). removeLinkIds : ids lus avec get_project. Tracé dans l'historique.",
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
        "Import groupé de fermes (jusqu'à 500). Pour chaque fiche : recherche de doublons en base et dans le lot (téléphone, email, nom, GPS), contacts déjà connus, puis création. dryRun (défaut true) n'écrit rien et renvoie le plan à présenter à l'utilisateur ; relancer avec dryRun: false après validation. Les fiches ressemblant à une ferme existante ou à une fiche précédente du lot sont ignorées (le plan du dryRun est celui qui sera appliqué) ; onDuplicate: \"create\" force la création, pour tout le lot ou fiche par fiche (onDuplicate dans la fiche, après vérification d'un faux doublon). Un nom identique ne compte pas si le département diffère. Pour compléter une ferme existante, utiliser update_farm.",
      inputSchema: importSchema.shape,
    },
    async (args) => json(await importFarms(args, ctx)),
  );

  return server;
}
