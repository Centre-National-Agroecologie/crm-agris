# CLAUDE.md

CRM d'agriculteurs du Centre National d'Agroécologie. Spécifications fonctionnelles :
`Specifications base de données d'agriculteurs.md` — s'y référer avant d'ajouter une fonctionnalité.
Le README liste ce qui est fait et la feuille de route.

## Commandes

Bun n'est pas forcément installé sur l'hôte : exécuter via le conteneur.

- `docker compose up -d` — environnement complet (app sur https://agris.dev.centre-national-agroecologie.fr)
- `docker compose exec app bun test` — tests unitaires (`tests/`)
- `docker compose exec app bun run check` — types Astro + TS (doit rester à 0 erreur)
- `docker compose exec app bun run db:generate --name <nom>` puis `db:migrate` — après toute modification de `src/db/schema.ts`.
  Ne jamais modifier une migration déjà commitée ; en générer une nouvelle.
  Changement de données (renommage d'un tag de référence…) : migration SQL manuelle via
  `db:generate --custom --name <nom>`, et mettre à jour `scripts/seed.ts` en conséquence.
- `docker compose exec app bun run auth:login-link [email] [--next /fermes] [--minutes 15]` — lien de connexion
  sans Google (voir ci-dessous).

## Tester dans le navigateur

L'application exige une session (connexion Google). Pour vérifier un rendu ou un comportement dans un vrai
navigateur (Playwright, Chrome headless) :

1. Créer un lien : `LINK=$(docker compose exec -T app bun run auth:login-link --next /fermes 2>/dev/null)`
   (sans email : premier administrateur). Seule l'URL sort sur stdout ; les messages vont sur stderr.
2. Ouvrir ce lien dans le navigateur piloté (`ignoreHTTPSErrors: true`, certificats de dev) : `/auth/token`
   ouvre une session (cookie `agris_session`) puis redirige vers `next`.
3. Le lien est **à usage unique** et expire (15 min par défaut) : en créer un nouveau pour chaque navigateur lancé.
   Jetons hachés en base (table `login_tokens`, `src/lib/auth.ts`).

Connexion OAuth du MCP (connecteur Claude) : parcours testable en ligne de commande (inscription `/oauth/register`,
lien de connexion avec `--next "/oauth/authorize?…"`, POST `decision=allow` avec l'en-tête `Origin`, `/oauth/token`).
Derrière Traefik, `security.allowedDomains` (astro.config.mjs, hôte de `APP_URL`) est indispensable : sans lui,
tout POST de formulaire reçoit 403 (vérification d'origine https/http).

Les scripts de test ponctuels et les captures vont dans le répertoire temporaire de la session, pas dans le dépôt.

## Conventions

- Interface, messages et commentaires en **français**. Noms de code (tables, variables) en anglais.
- Toute la logique métier va dans `src/lib/` et est partagée par les pages, l'API (`src/pages/api`) et le MCP (`src/lib/mcp.ts`).
  Une fonctionnalité utile à Claude doit aussi être exposée comme outil MCP.
- **Historique** : toute création/modification de fiche passe par `recordEvent` (`src/lib/history.ts`), avec l'auteur
  et l'origine (`web`, `mcp`, `import`…). C'est une exigence centrale des specs (« garder la mémoire des interactions »).
- **Transactions** Drizzle : dans `db.transaction(async (tx) => …)`, utiliser `tx` partout (pas `db`) ; les helpers
  acceptent un paramètre `Executor`.
- Les personnes (agriculteurs ET conseillers) sont dans la même table `persons` : un conseiller peut être agriculteur.
- Les vocabulaires autocomplétés (ateliers, cultures, leviers, élevages, sols, labels) sont dans `tags` avec une `category`.
  Le parc matériel n'en fait pas partie : texte libre `farms.equipment` (un matériel par ligne, marque et modèle tels que cités).
- **Localisation** : toute fiche (ferme, personne) ayant un début d'adresse doit avoir un point, même approximatif,
  pour la recherche par la carte. `completeLocation` (`src/lib/geocode.ts`) le calcule à la création/modification
  (adresse → commune → chef-lieu du département) et stocke `geoPrecision` (null = point saisi), affichée sur la fiche.
  Règles pures dans `geo-rules.ts`. Rattrapage des fiches existantes : `bun run geo:missing [--dry-run]`.
  Personne sans localisation propre (aucun point, ou chef-lieu du département) : point de la ferme dont elle est
  contact, `geoPrecision` = `ferme` (`syncPersonLocations`, `src/lib/person-location.ts`), à rappeler après tout
  changement de lien personne–ferme ou de point d'une ferme.
  Structures : point propre calculé de la même façon (commune, département, pays) ; sans localisation propre, elles
  sont affichées (recherche, fiche) au point de la première personne rattachée localisée, calculé à la lecture.
- **International** : le CRM n'est pas limité à la France (fermes, personnes, structures). `country` = code ISO
  (FR par défaut), `department` seulement en France (`departmentFor`), `region` (province, État) ailleurs. Règles pures
  dans `src/lib/countries.ts` (noms, `placeLabel` pour afficher un lieu, indicatifs téléphoniques). Géocodage : IGN en
  France, Nominatim ailleurs (1 requête/s), repli commune → région → pays. Un contact sans commune propre prend le pays
  de sa ferme. Ne jamais écarter une ferme d'un import parce qu'elle est hors de France.
- Téléphones stockés en E.164, emails en minuscules : toujours passer par `src/lib/normalize.ts` (avec le pays de la
  fiche : un numéro national est lu dans ce pays).
- Les fonctions pures (testables sans base) sont isolées (`normalize.ts`, `dedup-rules.ts`) : y ajouter des tests.
- Fermes fusionnées : jamais supprimées, `merged_into_id` renseigné ; les requêtes filtrent `merged_into_id IS NULL`.
- **Charte graphique** du Centre National d'Agroécologie (site centre-national-agroecologie.fr) : couleurs en variables
  `--cna-*` de `src/styles/global.css` (bleu-vert #063537, vert #2d7465, jaune #fab72a), titres en Calistoga, texte en
  Inter (paquets @fontsource), logos SVG officiels dans `public/brand/` (dossier Drive « 2_logo CNA mai 2023 »). Utiliser les variables, pas de couleur en dur.
- La saisie doit rester **très rapide** (exigence des specs) : autocomplétion partout, minimum de clics.
