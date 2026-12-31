#!/bin/sh
# Envia a versão gravada no git (HEAD) para o servidor e reinicia o que mudou.
# Uso: deploy/publicar.sh <destino do ssh>        a pasta do servidor vem de BASE (padrão /srv/band-manager)
set -eu
DESTINO=${1:?informe o destino do ssh, por exemplo root@servidor}
BASE=${BASE:-/srv/band-manager}
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
[ -z "$(git status --porcelain)" ] || echo "Aviso: há mudanças sem commit; elas não vão junto." >&2
git archive --format=tar HEAD | ssh "$DESTINO" "set -e
  rm -rf '$BASE/codigo.novo'; mkdir -p '$BASE/codigo.novo'; tar xf - -C '$BASE/codigo.novo'
  test -f '$BASE/.env' || { echo 'Falta $BASE/.env (veja deploy/exemplo.env)'; exit 1; }
  cp '$BASE/.env' '$BASE/codigo.novo/deploy/.env'
  cd '$BASE/codigo.novo/deploy' && docker compose build
  rm -rf '$BASE/codigo.antes'; if [ -d '$BASE/codigo' ]; then mv '$BASE/codigo' '$BASE/codigo.antes'; fi
  mv '$BASE/codigo.novo' '$BASE/codigo'
  cd '$BASE/codigo/deploy'
  docker compose up -d --remove-orphans
  docker compose restart caddy        # o Caddyfile é lido pela pasta, que acabou de ser trocada
  docker image prune -f >/dev/null
  docker compose ps"
