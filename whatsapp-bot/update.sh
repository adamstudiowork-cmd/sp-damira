#!/usr/bin/env bash
# Автообновление бота: раз в 10 минут (таймер spdamira-update) проверяет ветку main на GitHub.
# Если в папке whatsapp-bot/ что-то поменялось — подтягивает код, ставит пакеты и перезапускает бота.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_DIR"
git fetch -q origin main
if git diff --quiet HEAD origin/main -- whatsapp-bot/; then exit 0; fi
echo "$(date -Is) обновление: $(git rev-parse --short HEAD) → $(git rev-parse --short origin/main)"
git merge -q --ff-only origin/main
cd whatsapp-bot
npm install --omit=dev --no-audit --no-fund --silent
chmod +x keepalive.sh update.sh
sudo systemctl restart spdamira-wa
