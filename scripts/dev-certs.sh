#!/usr/bin/env bash
# Génère un certificat local de confiance pour *.dev.centre-national-agroecologie.fr avec mkcert
# (https://github.com/FiloSottile/mkcert).
# Sous WSL, c'est le navigateur Windows qui doit faire confiance au certificat : on utilise donc
# mkcert.exe (côté Windows) dont l'autorité est installée dans le magasin de certificats Windows.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=docker/traefik/certs
mkdir -p "$OUT"

if grep -qi microsoft /proc/version 2>/dev/null && MKCERT=$(command -v mkcert.exe || ls "/mnt/c/Program Files/mkcert/mkcert.exe" 2>/dev/null); then
  echo "WSL détecté : utilisation de $MKCERT"
  "$MKCERT" -install
  # mkcert.exe écrit dans un dossier Windows : on passe par un chemin converti
  "$MKCERT" -cert-file "$(wslpath -w "$OUT")\\dev.pem" -key-file "$(wslpath -w "$OUT")\\dev-key.pem" \
    "*.dev.centre-national-agroecologie.fr" dev.centre-national-agroecologie.fr localhost
else
  mkcert -install
  mkcert -cert-file "$OUT/dev.pem" -key-file "$OUT/dev-key.pem" \
    "*.dev.centre-national-agroecologie.fr" dev.centre-national-agroecologie.fr localhost
fi
echo "Certificats générés dans $OUT/"
echo "Pour les prendre en compte : docker compose up -d --force-recreate traefik"
