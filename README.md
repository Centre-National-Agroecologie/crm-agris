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
| Claude | Serveur MCP HTTP sur `/mcp`, jetons personnels créés depuis `/compte` |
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

1. Se connecter à l'application, aller sur **/compte**, créer un jeton.
2. `claude mcp add --transport http agris https://agris.…/mcp --header "Authorization: Bearer <jeton>"`

Sous WSL avec le certificat mkcert, Claude Code doit faire confiance à l'autorité locale :
`export NODE_EXTRA_CA_CERTS=/mnt/c/Users/<vous>/AppData/Local/mkcert/rootCA.pem` avant de lancer `claude`.

Outils exposés :

- Fermes : `search_farms`, `get_farm`, `create_farm`, `update_farm`, `import_farms` (import groupé avec simulation et détection de doublons)
- Personnes (agriculteurs, conseillers) : `search_persons`, `get_person`, `create_person`, `update_person`, `link_person_to_farm`, `unlink_person_from_farm`
- Projets et structures : `list_projects`, `add_to_project`, `list_structures`
- Divers : `list_tags`, `geocode_address`, `add_history_event`

Le serveur envoie des consignes à Claude à la connexion (`INSTRUCTIONS` dans `src/lib/mcp.ts`) : chercher avant de créer,
ne rien inventer, toujours indiquer la source, présenter le plan avant un import. Toute écriture via MCP est tracée
dans l'historique (origine `mcp`).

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
    farms.ts          Recherche à facettes, fiche, création rapide, mise à jour historisée
    history.ts        Historique des interactions (automatique + manuel)
    dedup*.ts         Détection de doublons, refus mémorisés, fusion
    auth.ts           Google Workspace + sessions
    mcp.ts            Outils MCP
    normalize.ts      Téléphones, emails, noms, départements
  pages/              Pages Astro et routes API (/api/*, /mcp, /auth/*)
  components/         Îlots React (recherche, carte, formulaire de création)
drizzle/              Migrations SQL générées
scripts/              migrate, seed, deploy, dev-certs
tests/                Tests (bun test)
```

## Feuille de route

Fait dans l'initialisation :

- [x] Modèle de données complet (fermes, personnes agri/conseillers, structures, tags, projets, historique, doublons, HubSpot)
- [x] Connexion Google Workspace, sessions
- [x] Recherche fermes : facettes avec compteurs, scroll infini, carte, export Excel
- [x] Création rapide de ferme (contacts multiples, adresse géocodée, contact source créé à la volée, tags autocomplétés)
- [x] Fiche ferme modifiable sur place (champs, contacts, conseillers, structures, tags, liens, projets, statut, « à vérifier »), historique
- [x] Serveur MCP + jetons d'API (fermes, personnes, projets, historique)
- [x] Services de dédoublonnage (détection, refus, fusion) — sans interface
- [x] Docker dev/prod, CI, script de déploiement, tests unitaires

À faire :

- [ ] Conseillers : recherche multicritère + carto, fiche (structures, agris connus, ajout d'agri depuis la fiche)
- [ ] Structures : liste, fiche, liens n-n éditables depuis chaque fiche
- [ ] Interface de dédoublonnage (choix champ par champ, refus de fusion)
- [ ] Page « À compléter » : saisie en tableau des infos manquantes, un seul bouton Enregistrer
- [ ] Import des cultures et leviers depuis Triple Performance ; import d'une fiche Triple Performance / d'un Excel
- [ ] Synchronisation HubSpot des contacts `hubspot_opt_in`
- [ ] Carte : endpoint dédié renvoyant tous les points (aujourd'hui, seulement les fermes chargées dans la liste)
- [ ] Projets : CRUD
- [ ] Tests d'intégration (base MySQL de test)
