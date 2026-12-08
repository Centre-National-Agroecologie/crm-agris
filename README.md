# crm-agris

Un CRM pour gérer notre base de contacts d'agriculteurs, de conseillers et de structures,
et la mémoire de nos interactions avec eux. Spécifications : [`Specifications base de données d'agriculteurs.md`](./Specifications%20base%20de%20donn%C3%A9es%20d'agriculteurs.md).

## Stack

| Rôle | Outil |
|---|---|
| Application | [Astro](https://astro.build) (SSR, adapter Node standalone) exécuté par [Bun](https://bun.sh), îlots React |
| Base de données | MySQL 8.4 + [Drizzle ORM](https://orm.drizzle.team) (migrations SQL dans `drizzle/`) |
| Connexion | Google Workspace uniquement (OAuth/OIDC via `arctic`, restreint au domaine) |
| Géocodage | Géoplateforme IGN (ex-API Adresse), gratuit sans clé |
| Carte | Leaflet + OpenStreetMap |
| Géocodage | IGN Géoplateforme (France), Nominatim / OpenStreetMap (autres pays) |
| Claude | Serveur MCP HTTP sur `/mcp`, connexion OAuth (connecteur Claude) ou jeton personnel créé depuis `/compte` |
| Mails | SMTP (Mailpit en dev, Brevo en prod) |
| Dev | Docker Compose : app, MySQL, DBGate, Mailpit, Traefik (reverse proxy HTTPS) |

## Démarrage en développement

Prérequis : Docker, [mkcert](https://github.com/FiloSottile/mkcert).

```bash
cp .env.example .env              # puis renseigner GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
./scripts/dev-certs.sh            # certificat HTTPS local *.dev.centre-national-agroecologie.fr
docker compose up -d              # installe les dépendances, applique les migrations, lance Astro
docker compose exec app bun run db:seed   # vocabulaires de référence (OTEX, élevages, sols)
```

Si le DNS ne résout pas déjà les noms `*.dev.centre-national-agroecologie.fr` vers la machine locale,
ajouter dans le fichier hosts (sous WSL : celui de Windows, `C:\Windows\System32\drivers\etc\hosts`) :

```
127.0.0.1 agris.dev.centre-national-agroecologie.fr dbgate.dev.centre-national-agroecologie.fr mail.dev.centre-national-agroecologie.fr traefik.dev.centre-national-agroecologie.fr
```

- Application : https://agris.dev.centre-national-agroecologie.fr
- DBGate : https://dbgate.dev.centre-national-agroecologie.fr
- Mailpit : https://mail.dev.centre-national-agroecologie.fr
- Traefik (tableau de bord) : https://traefik.dev.centre-national-agroecologie.fr

**Google OAuth** : dans la console Google Cloud, créer un identifiant OAuth « Application Web » avec
l'URI de redirection `https://agris.dev.centre-national-agroecologie.fr/auth/callback` (et celle de prod).
Seuls les comptes `@GOOGLE_WORKSPACE_DOMAIN` peuvent se connecter.

### Commandes courantes

Bun n'a pas besoin d'être installé sur la machine : tout passe par le conteneur `app`.

```bash
docker compose exec app bun test            # tests unitaires
docker compose exec app bun run check       # vérification des types
docker compose exec app bun run db:generate # génère une migration après modification de src/db/schema.ts
docker compose exec app bun run db:migrate  # applique les migrations
docker compose logs -f app
```

## Connecter Claude (MCP)

Connexion OAuth (spécification MCP) : il suffit d'ajouter l'adresse `https://agris.…/mcp` comme connecteur, puis
de se connecter (Google) et de cliquer sur « Autoriser ». Les étapes sont rappelées sur **/compte** (menu de l'utilisateur → « Connexion LLM »).

- **claude.ai / application Claude** : Paramètres → Connecteurs → Ajouter un connecteur personnalisé → coller l'adresse.
  Les serveurs de Claude appellent alors le CRM : l'application doit être joignable depuis Internet (pas l'instance de dev locale).
- **Claude Code** : `claude mcp add --transport http agris https://agris.…/mcp`, puis `/mcp` → agris → Authenticate.

Fonctionnement (`src/lib/oauth.ts`, règles pures dans `oauth-rules.ts`) : `/mcp` répond 401 avec
`WWW-Authenticate: Bearer resource_metadata=…` ; le client lit `/.well-known/oauth-protected-resource` et
`/.well-known/oauth-authorization-server`, s'inscrit seul (`/oauth/register`, RFC 7591), envoie l'utilisateur sur
`/oauth/authorize` (session CRM exigée, page « Autoriser »), échange le code contre des jetons (`/oauth/token`, PKCE S256
obligatoire). Jeton d'accès d'une heure, jeton de renouvellement changé à chaque usage ; chaque connexion est une ligne
de `api_tokens`, révocable sur /compte. Seuls les hash des codes et jetons sont stockés.

Pour un script ou un client sans OAuth : jeton manuel créé sur /compte (section « Avancé »), passé en
`--header "Authorization: Bearer <jeton>"`.

Sous WSL avec le certificat mkcert, Claude Code doit faire confiance à l'autorité locale :
`export NODE_EXTRA_CA_CERTS=/mnt/c/Users/<vous>/AppData/Local/mkcert/rootCA.pem` avant de lancer `claude`.

Outils exposés :

- Fermes : `search_farms` (dont fiches incomplètes ou à vérifier), `get_farm`, `create_farm`, `update_farm`, `import_farms` (import groupé avec simulation et détection de doublons)
- Doublons : `find_duplicate_farms`, `merge_farms`, `merge_persons`, `mark_farms_distinct`
- Personnes (agriculteurs, conseillers) : `search_persons`, `get_person`, `create_person`, `update_person`, `link_person_to_farm`, `unlink_person_from_farm`
- Conseillers (ou agriculteurs, `roles`) : `search_advisors` (multicritère, y compris sur les fermes suivies ou dont la personne est contact)
- Structures : `list_structures`, `get_structure`, `create_structure`, `update_structure` (rattacher personnes et fermes)
- Projets : `list_projects`, `get_project`, `add_to_project`, `update_project`
- Recherche globale : `search_all` (fermes, personnes, structures, projets)
- Divers : `list_tags`, `geocode_address`, `add_history_event`

Le serveur envoie des consignes à Claude à la connexion (`INSTRUCTIONS` dans `src/lib/mcp.ts`) : chercher avant de créer,
ne rien inventer, toujours indiquer la source, présenter le plan avant un import. Toute écriture via MCP est tracée
dans l'historique (origine `mcp`).

Les imports (Triple Performance, tableurs…) passent par Claude et le MCP (`import_farms`, `update_farm`, `list_tags`) :
pas d'importeur dédié dans l'application.

## Production

L'image est construite et poussée sur GHCR par la CI (`.github/workflows/ci.yml`) à chaque push sur `main`.
Sur le VPS, dans un dossier contenant `docker-compose.prod.yml`, `scripts/deploy.sh` et `.env` :

```bash
./scripts/deploy.sh   # pull de l'image, sauvegarde MySQL, migrations, redémarrage
```

L'application écoute sur `127.0.0.1:4321`, à exposer derrière le reverse proxy HTTPS du VPS.
Les sauvegardes sont dans `backups/` (30 dernières conservées).

## Organisation du code

```
src/
  db/schema.ts        Modèle de données (commenté) — source de vérité des migrations
  lib/                Logique métier, partagée entre pages, API et MCP
    farms.ts          Recherche à facettes, fiche, création, mise à jour historisée
    persons.ts        Personnes (agriculteurs, conseillers) : fiche, création, mise à jour, liens aux fermes
    person-search.ts  Recherche multicritère des personnes (conseillers, agriculteurs)
    roles.ts          Rôles des personnes (pur)
    structures.ts     Structures et leurs rattachements
    complete.ts       Page « À compléter » : liste et enregistrement groupé
    projects.ts       Projets et leurs participants
    search.ts         Recherche globale
    history.ts        Historique des interactions (automatique + manuel)
    dedup*.ts         Détection de doublons, refus mémorisés, fusion
    auth.ts           Google Workspace + sessions
    oauth*.ts         OAuth du MCP (connecteur Claude : inscription, autorisation, jetons)
    mcp.ts            Outils MCP
    normalize.ts      Téléphones, emails, noms, départements
  pages/              Pages Astro et routes API (/api/*, /mcp, /auth/*, /oauth/*, /.well-known/*)
  components/         Îlots React (recherche, carte, formulaire de création)
drizzle/              Migrations SQL générées
scripts/              migrate, seed, deploy, dev-certs
tests/                Tests (bun test)
```

## Feuille de route

Fait dans l'initialisation :

- [x] Modèle de données complet (fermes, personnes agri/conseillers, structures, tags, projets, historique, doublons, HubSpot)
- [x] Connexion Google Workspace, sessions
- [x] International : fermes, personnes et structures dans n'importe quel pays (pays, région/province, téléphone lu selon le pays, géocodage OpenStreetMap hors de France, filtre Pays dans les recherches, colonnes Région et Pays dans les exports)
- [x] Recherche fermes : texte libre aussi dans la description, le parc matériel, les particularités et l'historique (extrait affiché dans le résultat), facettes avec compteurs (dont projets), scroll infini, carte permanente de tous les résultats, filtres dans l'URL, export Excel
- [x] Création d'une fiche (ferme, personne, structure, projet) : on saisit le nom (fiches au nom proche proposées pour éviter les doublons), puis tout se complète sur la fiche
- [x] Pages de recherche (fermes, personnes, structures, projets) au même format : critères à gauche, recherche plein texte au-dessus des résultats en cartes, carte (fermes, personnes), export Excel des résultats et bouton de création en haut à droite ; sur mobile, seulement la recherche et les résultats
- [x] Fiche ferme modifiable sur place (champs, parc matériel en texte libre — un matériel par ligne, marque et modèle —, contacts, conseillers, structures, tags, liens, projets, statut, « à vérifier »), historique
- [x] Liens des fermes et des personnes en cartes (aperçu OpenGraph : titre, illustration, description, favicon), aperçus mis en cache (`bun run links:preview` pour les manquants) ; la première illustration s'affiche en haut à droite de la fiche (pas sur mobile)
- [x] Date de création des pages liées (vidéo, page Triple Performance, article) : entrée « Publication » datée dans l'historique d'interaction (`bun run links:dates [--dry-run]` pour les liens existants ; YouTube limite les lectures, relancer pour les vidéos restantes)
- [x] Projets des fermes Triple Performance réalignés sur l'attribut du wiki « A été créé dans le cadre du projet » (`bun run tp:projects [--dry-run]`, projets manquants créés, projets absents du wiki comme AF4EU conservés)
- [x] Personnes (menu « Personnes », ex-« Conseillers ») : recherche multicritère (texte libre aussi dans la fonction, la présentation, les notes et l'historique, extrait affiché) avec filtre de rôle (conseillers, agriculteurs), thématiques, structures, départements, « fermes ayant… » (suivies ou dont la personne est contact), en liste et carte, avec nombre de fermes et dernière interaction ; `/conseillers` redirige vers `/personnes?role=advisor`
- [x] Fiche personne (agriculteur/conseiller) modifiable : coordonnées, localisation, structures, thématiques, fermes connues et carte, ajout d'une ferme depuis la fiche, liens (page Triple Performance…), projets, statut, historique ; sans adresse propre, la personne est placée au point de sa ferme (précision « ferme »)
- [x] Structures : liste, création, fiche modifiable ; liens personnes/fermes éditables depuis chaque fiche
- [x] Serveur MCP + connexion OAuth (connecteur Claude en un clic) + jetons d'API (fermes, personnes, conseillers, structures, projets, historique)
- [x] Suppression définitive d'une ferme ou d'une personne (fiche, liens et historique propre ; confirmation et motif, suppression notée dans l'historique des fiches liées), aussi via le MCP (`delete_farm`, `delete_person`, avec `confirm: true`)
- [x] Dédoublonnage : paires candidates (téléphone, email, nom, agriculteur, GPS ; un nom identique dans un autre département ou un point approximatif ne comptent pas), choix champ par champ, fusion de l'historique et des liens (un agriculteur présent sur les deux fermes n'a plus qu'une fiche), refus mémorisé
- [x] Page « À compléter » : saisie en tableau des infos manquantes (adresse géocodée, téléphone, email, contact, description) et file « à vérifier », un seul bouton Enregistrer (Ctrl+S)
- [x] Projets : liste, création, fiche (dates, description, fermes et personnes, carte, historique), filtre « projet » dans la recherche
- [x] Recherche globale dans l'en-tête (raccourci « / ») et page de résultats
- [x] Docker dev/prod, CI, script de déploiement, tests unitaires

À faire :

- [x] HubSpot depuis la fiche personne (bloc Coordonnées) : contacts de même nom et prénom (ou même email), reprise du nom, de l'email, du téléphone ou de l'adresse (rue, code postal, commune, pays, repris d'un bloc) dans la fiche, ou mise à jour du contact HubSpot ; création du contact HubSpot à partir de la fiche ; le CRM garde l'identifiant du contact lié ; rien d'automatique (ni import, ni MCP)
- [ ] Lien vers la fiche du CRM dans HubSpot (plus de propriété personnalisée disponible dans le compte HubSpot : écrit seulement si `crm_agris_url` existe)
- [ ] Liste des agriculteurs (personnes non conseillers) : pour l'instant accessibles via les fiches fermes
- [ ] Tests d'intégration (base MySQL de test)
