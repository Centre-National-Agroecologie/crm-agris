#!/usr/bin/env bash
# Déploiement en production, à lancer sur le VPS depuis le dossier du projet
# (qui contient docker-compose.prod.yml et .env) :
#   1. récupère la nouvelle image, 2. sauvegarde la base, 3. applique les migrations, 4. redémarre.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.prod.yml"

echo "→ Récupération de l'image"
$COMPOSE pull app

echo "→ Démarrage de MySQL"
$COMPOSE up -d --wait mysql

echo "→ Sauvegarde de la base"
mkdir -p backups
set -a; source .env; set +a
$COMPOSE exec -T mysql mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction "$MYSQL_DATABASE" \
  | gzip > "backups/agris-$(date +%Y%m%d-%H%M%S).sql.gz"
ls -1t backups/*.sql.gz | tail -n +31 | xargs -r rm -- # garde les 30 dernières

echo "→ Migrations"
$COMPOSE run --rm app bun run db:migrate

echo "→ Redémarrage de l'application"
$COMPOSE up -d --wait app
docker image prune -f >/dev/null

echo "✓ Déployé"
