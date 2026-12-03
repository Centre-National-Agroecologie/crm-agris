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

## Conventions

- Interface, messages et commentaires en **français**. Noms de code (tables, variables) en anglais.
- Toute la logique métier va dans `src/lib/` et est partagée par les pages, l'API (`src/pages/api`) et le MCP (`src/lib/mcp.ts`).
  Une fonctionnalité utile à Claude doit aussi être exposée comme outil MCP.
- **Historique** : toute création/modification de fiche passe par `recordEvent` (`src/lib/history.ts`), avec l'auteur
  et l'origine (`web`, `mcp`, `import`…). C'est une exigence centrale des specs (« garder la mémoire des interactions »).
- **Transactions** Drizzle : dans `db.transaction(async (tx) => …)`, utiliser `tx` partout (pas `db`) ; les helpers
  acceptent un paramètre `Executor`.
- Les personnes (agriculteurs ET conseillers) sont dans la même table `persons` : un conseiller peut être agriculteur.
- Les vocabulaires autocomplétés (ateliers, cultures, leviers, matériel, élevages, sols) sont dans `tags` avec une `category`.
- Téléphones stockés en E.164, emails en minuscules : toujours passer par `src/lib/normalize.ts`.
- Les fonctions pures (testables sans base) sont isolées (`normalize.ts`, `dedup-rules.ts`) : y ajouter des tests.
- Fermes fusionnées : jamais supprimées, `merged_into_id` renseigné ; les requêtes filtrent `merged_into_id IS NULL`.
- La saisie doit rester **très rapide** (exigence des specs) : autocomplétion partout, minimum de clics.
