#!/usr/bin/env bash
# Установка WhatsApp-бота SP Damira на чистую Ubuntu (Oracle Cloud Free).
# Запуск на сервере:  curl -fsSL https://raw.githubusercontent.com/adamstudiowork-cmd/sp-damira/main/whatsapp-bot/install.sh | bash
set -euo pipefail
REPO=https://github.com/adamstudiowork-cmd/sp-damira.git
BRANCH=${BRANCH:-main}
HOME_DIR=/home/$(whoami)
APP=$HOME_DIR/sp-damira/whatsapp-bot
USER_NAME=$(whoami)

echo "== 1/6 Обновление системы и git"
sudo apt-get update -y -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl ca-certificates

echo "== 2/6 Файл подкачки 2 ГБ (на VM с 1 ГБ памяти без него установка может упасть)"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== 3/6 Node.js 22"
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
  sudo apt-get install -y -qq nodejs
fi
node -v

echo "== 4/6 Код бота"
if [ -d "$HOME_DIR/sp-damira/.git" ]; then
  git -C "$HOME_DIR/sp-damira" fetch -q origin "$BRANCH" && git -C "$HOME_DIR/sp-damira" checkout -q "$BRANCH" && git -C "$HOME_DIR/sp-damira" pull -q
else
  git clone -q -b "$BRANCH" "$REPO" "$HOME_DIR/sp-damira"
fi
cd "$APP"
npm install --omit=dev --no-audit --no-fund
if [ ! -f config.env ]; then
  cp config.example.env config.env
  sed -i "s/^WA_SECRET=.*/WA_SECRET=${WA_SECRET:-$(openssl rand -hex 16)}/" config.env
fi
chmod 600 config.env

echo "== 5/6 Время по Москве"
sudo timedatectl set-timezone Europe/Moscow || true

echo "== 6/6 Службы systemd"
sudo tee /etc/systemd/system/spdamira-wa.service >/dev/null <<UNIT
[Unit]
Description=SP Damira WhatsApp reminders
After=network-online.target
Wants=network-online.target

[Service]
User=$USER_NAME
WorkingDirectory=$APP
ExecStart=/usr/bin/node $APP/bot.js
Restart=always
RestartSec=20
MemoryMax=600M

[Install]
WantedBy=multi-user.target
UNIT
sudo tee /etc/systemd/system/spdamira-keepalive.service >/dev/null <<UNIT
[Unit]
Description=Light CPU load so Oracle does not reclaim the free VM as idle

[Service]
User=$USER_NAME
ExecStart=$APP/keepalive.sh
Nice=19
CPUSchedulingPolicy=idle
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
sudo tee /etc/systemd/system/spdamira-update.service >/dev/null <<UNIT
[Unit]
Description=SP Damira WhatsApp bot: pull updates from GitHub

[Service]
Type=oneshot
User=$USER_NAME
ExecStart=$APP/update.sh
UNIT
sudo tee /etc/systemd/system/spdamira-update.timer >/dev/null <<UNIT
[Unit]
Description=Check for bot updates every 10 minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=10min

[Install]
WantedBy=timers.target
UNIT
echo "$USER_NAME ALL=(root) NOPASSWD: /usr/bin/systemctl restart spdamira-wa" | sudo tee /etc/sudoers.d/spdamira-wa >/dev/null
sudo chmod 440 /etc/sudoers.d/spdamira-wa
sudo systemctl daemon-reload
sudo systemctl enable --now spdamira-update.timer >/dev/null 2>&1
sudo systemctl enable --now spdamira-keepalive >/dev/null 2>&1
sudo systemctl enable spdamira-wa >/dev/null 2>&1
if [ "${START:-0}" = "1" ]; then sudo systemctl restart spdamira-wa; fi

echo
echo "Готово. Секрет для Apps Script (строка var WA_SECRET = '...'):"
echo
grep '^WA_SECRET=' config.env | cut -d= -f2
echo
echo "Дальше: вставьте секрет в Code.gs, затем  cd $APP && npm run link  и отсканируйте QR."
echo "После подключения:  sudo systemctl start spdamira-wa"
