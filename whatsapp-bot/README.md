# WhatsApp-напоминания клиентам (сервер Oracle Cloud Free)

Что делает бот:

- каждые 30 секунд смотрит записи в Google Таблице «SP Damira — заявки с сайта»;
- **сразу подтверждает новую запись** в WhatsApp (в любое время суток — клиент только что записался сам), в таблице отметка «подтверждение ✓», в Telegram-группе — «✅ подтверждение записи отправлено»;
- пишет клиенту в WhatsApp **за сутки** и **за 2 часа** до визита (с 9:00 до 21:30 по Москве);
- учитывает выбор клиента на сайте: «За сутки» — только за сутки, «За 3 часа» — только за 3 часа, «Не нужно» — не пишет.
  Записи из Telegram и вручную — оба напоминания;
- не пишет по отменённым записям («Отменена») и строкам «Занято», и тем, кто записался только что;
- отмечает отправку в новой колонке таблицы **WhatsApp** («сутки ✓ 19.12 14:00», «нет WhatsApp»);
- в Telegram-группу «SP Damira заявки сайт» присылает QR для подключения номера, ответы клиентов на напоминание и тревогу, если номер отвязался;
- команды в группе: **/wa** — на связи ли бот, **/walink** — новый QR-код.

Номер подключается как «связанное устройство» WhatsApp (как WhatsApp Web). Лучше отдельный номер салона:
на этом телефоне WhatsApp должен оставаться установленным и раз в пару недель выходить в интернет.

---

## Шаг 1. Создать сервер в Oracle

1. https://cloud.oracle.com → войти → меню ☰ → **Compute → Instances → Create instance**.
2. **Name**: `spdamira-wa`.
3. **Image and shape → Edit**:
   - Image: **Change image → Canonical Ubuntu → 24.04** (не Minimal).
   - Shape: **Change shape → Ampere → VM.Standard.A1.Flex**, 1 OCPU, 6 GB.
     Если при создании пишет *Out of capacity* — выберите **Specialty and previous generation → VM.Standard.E2.1.Micro** (1 ГБ памяти, этого хватает).
4. **Networking**: оставьте «Create new virtual cloud network» и «Assign a public IPv4 address» = **Yes**.
5. **Add SSH keys → Generate a key pair for me → Save private key** (файл `ssh-key-….key` скачается в «Загрузки»). Не теряйте его.
6. **Create**. Через 1–2 минуты статус станет **Running**; скопируйте **Public IP address**.

Открывать порты не нужно: бот сам ходит в интернет, к нему никто не подключается.

## Шаг 2. Зайти на сервер (Mac → Терминал)

```bash
chmod 600 ~/Downloads/ssh-key-*.key
ssh -i ~/Downloads/ssh-key-*.key ubuntu@ПУБЛИЧНЫЙ_IP
```
На вопрос «Are you sure…» ответьте `yes`.

## Шаг 3. Установить бота (одна команда на сервере)

```bash
curl -fsSL https://raw.githubusercontent.com/adamstudiowork-cmd/sp-damira/main/whatsapp-bot/install.sh | bash
```
Займёт 3–5 минут. В конце скрипт напечатает **секрет** — строку из 32 символов. Скопируйте её.

## Шаг 4. Обновить Apps Script

1. Откройте проект Apps Script «SP Damira заявки» (тот же, где Telegram-бот).
2. **Сначала скопируйте себе** значения строк `TG_TOKEN`, `SHEET_ID`, `TG_HOOK_SECRET` — после замены кода их надо вернуть.
3. Замените весь код на новый `google-sheets/Code.gs` из репозитория, верните три значения и впишите секрет из шага 3:
   `var WA_SECRET = 'секрет';` → Сохранить.
4. **Начать развертывание → Управление развертываниями → карандаш → Версия: новая → Развернуть** (адрес не меняется).

## Шаг 5. Подключить номер

```bash
sudo systemctl start spdamira-wa
```
Через минуту в Telegram-группу придёт **QR-код картинкой**. На телефоне салона: **WhatsApp → Настройки → Связанные устройства →
Привязка устройства** → наведите камеру на QR в Telegram (код обновляется каждые 20 секунд, старый удаляется).
После скана в группу придёт «✅ номер подключён».

Если не успели за 10 минут или номер позже отвязался — напишите в группе **/walink**, и через 5 минут придёт новый QR.
Подключение по коду вместо QR: `sudo systemctl stop spdamira-wa && cd ~/sp-damira/whatsapp-bot && npm run link -- --phone 79800996391`.

## Установка без терминала (cloud-init)

При создании VM в Oracle: **Show advanced options → Management → Initialization script → Paste cloud-init script**, вставить:
```bash
#!/bin/bash
sudo -u ubuntu -H env WA_SECRET=СЕКРЕТ START=1 bash -c 'curl -fsSL https://raw.githubusercontent.com/adamstudiowork-cmd/sp-damira/main/whatsapp-bot/install.sh | bash'
```
Через 5–10 минут после создания VM QR-код сам придёт в Telegram-группу.

## Проверка

- В Telegram-группе: `/wa` → «✅ WhatsApp-бот: последняя связь N мин назад. Состояние: подключён».
- Журнал на сервере: `journalctl -u spdamira-wa -f` (выход — Ctrl+C).
- Хотите сначала без отправки клиентам: в `config.env` поставьте `DRY_RUN=1`, `sudo systemctl restart spdamira-wa` — в журнале будет видно, кому и что ушло бы.

## Полезное

| Что | Команда |
|---|---|
| Перезапустить | `sudo systemctl restart spdamira-wa` |
| Остановить | `sudo systemctl stop spdamira-wa` |
| Обновить код | само: таймер `spdamira-update` раз в 10 минут берёт новую версию из GitHub (main) и перезапускает бота. Вручную: `~/sp-damira/whatsapp-bot/update.sh` |
| Тексты, тихие часы, адрес | `nano ~/sp-damira/whatsapp-bot/config.env`, тексты — `logic.js` (`messageFor`) |
| Переподключить номер | `/walink` в Telegram-группе |

## Чтобы Oracle не забрал бесплатный сервер

Oracle может остановить бесплатную VM, если 7 дней подряд загрузка CPU по 95-му перцентилю ниже 20%
([правило Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm)). Бот почти не нагружает процессор,
поэтому установлена служба `spdamira-keepalive`: каждый час 12 минут лёгкой нагрузки с самым низким приоритетом.
Надёжнее всего — перевести аккаунт Oracle на **Pay As You Go** (Billing → Upgrade): бесплатные ресурсы остаются бесплатными,
а правило о простое действует только для бесплатных аккаунтов. Нужна карта; списаний не будет, пока используете только Always Free.

## Риски WhatsApp

Это неофициальное подключение (как WhatsApp Web). Бот пишет мало и с паузами, только тем, кто записался сам,
но WhatsApp в редких случаях блокирует номера за автоматизацию — поэтому лучше отдельный номер салона, а не личный.
