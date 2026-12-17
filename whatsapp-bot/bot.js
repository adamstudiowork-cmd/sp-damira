// SP Damira — WhatsApp-напоминания клиентам.
// Раз в POLL_MIN минут берёт записи из Google Таблицы (через веб-приложение Apps Script),
// за сутки и за 2 часа до визита пишет клиенту в WhatsApp, отмечает это в таблице
// и сообщает в Telegram-группу о важном (номер отключился, клиент ответил).
//
//   node bot.js --link                  подключить номер по QR-коду (в терминале)
//   node bot.js --link --phone 7980...  подключить по коду из 8 символов (без QR)
//   node bot.js                         обычная работа (запускает systemd)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers } from 'baileys';
import { due, keyOf, KINDS, messageFor, normPhone, pruneSent } from './logic.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.join(DIR, 'auth');
const STATE_FILE = path.join(DIR, 'state.json');
const UNLINKED_FLAG = path.join(DIR, '.unlinked-notified'); // чтобы не повторять тревогу каждые 30 минут

// ---- настройки из config.env ----
function loadEnv() {
  const f = path.join(DIR, 'config.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadEnv();
const cfg = {
  scriptUrl: process.env.SCRIPT_URL || '',
  secret: process.env.WA_SECRET || '',
  pollMin: Math.max(1, Number(process.env.POLL_MIN || 5)),
  quietFrom: process.env.QUIET_FROM || '09:00',
  quietTo: process.env.QUIET_TO || '21:30',
  dryRun: process.env.DRY_RUN === '1',
  salon: {
    name: process.env.SALON_NAME || 'SP Damira',
    address: process.env.SALON_ADDRESS || 'ул. Шарикоподшипниковская, 11, стр. 5, ТЦ «Аструм», м. Дубровка',
    phone: process.env.SALON_PHONE || '+7 980 099-63-91',
  },
};

const args = process.argv.slice(2);
const LINK = args.includes('--link');
const pairPhone = args.includes('--phone') ? normPhone(args[args.indexOf('--phone') + 1]) : '';

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Apps Script ----
let waState = 'запуск';
async function api(action, extra = {}) {
  if (!cfg.scriptUrl || !cfg.secret) throw new Error('В config.env не заданы SCRIPT_URL и WA_SECRET');
  const r = await fetch(cfg.scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ wa_secret: cfg.secret, action, state: waState, ...extra }),
    redirect: 'follow',
    signal: AbortSignal.timeout(60000),
  });
  const j = await r.json();
  if (!j.ok) throw new Error('Apps Script: ' + (j.error || r.status));
  return j;
}
const notify = (text) => api('notify', { text }).catch((e) => log('notify failed:', e.message));

// ---- память отправок (на случай, если отметка в таблицу не прошла) ----
function loadSent() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } }
function saveSent(s) { fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(s)); fs.renameSync(STATE_FILE + '.tmp', STATE_FILE); }
const sent = loadSent();
const reminded = new Map(); // номер → {name, until} — чьи ответы пересылать в Telegram

// ---- WhatsApp ----
let sock = null, connected = false, loggedOutNotified = false;

async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  if (!LINK && !state.creds.registered) {
    waState = 'номер не подключён';
    log('Номер WhatsApp не подключён. Остановите службу и выполните: npm run link');
    if (!fs.existsSync(UNLINKED_FLAG)) fs.writeFileSync(UNLINKED_FLAG, '1'), await notify('номер не подключён — бот не может слать напоминания. Нужно заново подключить номер (инструкция: whatsapp-bot/README.md, шаг «Подключить номер»).');
    await sleep(30 * 60e3);
    process.exit(1); // systemd перезапустит
  }
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* возьмём встроенную */ }
  sock = makeWASocket({
    auth: state,
    ...(version ? { version } : {}),
    browser: Browsers.ubuntu('SP Damira'),
    logger: pino({ level: 'warn' }),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on('creds.update', saveCreds);

  let pairingAsked = false;
  sock.ev.on('connection.update', async (u) => {
    if (u.qr && LINK) {
      if (pairPhone && !pairingAsked) {
        pairingAsked = true;
        const code = await sock.requestPairingCode(pairPhone);
        console.log(`\nКод для подключения: ${code}\nWhatsApp на телефоне салона → Настройки → Связанные устройства → Привязка устройства → «Привязать по номеру телефона» и введите код.\n`);
      } else if (!pairPhone) {
        console.log('\nОтсканируйте QR: WhatsApp на телефоне салона → Настройки → Связанные устройства → Привязка устройства.\n');
        qrcode.generate(u.qr, { small: true });
      }
    }
    if (u.connection === 'open') {
      connected = true; loggedOutNotified = false; waState = 'подключён';
      fs.rmSync(UNLINKED_FLAG, { force: true });
      log('WhatsApp подключён как', sock.user?.id);
      if (LINK) {
        console.log('\n✅ Номер подключён. Можно закрыть (Ctrl+C) и запустить службу: sudo systemctl start spdamira-wa\n');
        await notify('✅ номер подключён, напоминания клиентам включены.');
        await sleep(5000);
        process.exit(0);
      }
    }
    if (u.connection === 'close') {
      connected = false;
      const code = u.lastDisconnect?.error?.output?.statusCode;
      log('WhatsApp отключился, код', code);
      if (code === DisconnectReason.loggedOut) {
        waState = 'номер отвязан';
        if (!loggedOutNotified && !fs.existsSync(UNLINKED_FLAG)) {
          loggedOutNotified = true; fs.writeFileSync(UNLINKED_FLAG, '1');
          await notify('⚠️ номер отвязан от бота (вышли на телефоне или WhatsApp сбросил сессию). Напоминания не отправляются. Нужно заново подключить номер: whatsapp-bot/README.md, шаг «Подключить номер».');
        }
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        if (!LINK) { await sleep(60e3); process.exit(1); }
      }
      waState = 'переподключение';
      setTimeout(connect, code === DisconnectReason.restartRequired ? 500 : 5000);
    }
  });

  // Ответы клиентов, которым мы недавно писали, — в Telegram-группу
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      if (m.key.fromMe) continue;
      const jid = [m.key.remoteJid, m.key.remoteJidAlt].find((j) => j && j.endsWith('@s.whatsapp.net'));
      if (!jid) continue;
      const num = jid.split('@')[0];
      const who = reminded.get(num);
      if (!who || who.until < Date.now()) continue;
      const msg = m.message || {};
      const text = msg.conversation || msg.extendedTextMessage?.text || (msg.audioMessage ? '[голосовое]' : '[вложение]');
      await notify(`💬 ответ клиента ${who.name} (+${num}):\n${text}`);
    }
  });
}

// ---- отправка напоминаний ----
async function tick() {
  let items;
  try { items = (await api('list')).items; } catch (e) { log('Таблица недоступна:', e.message); return; }
  pruneSent(sent, Date.now());
  if (!connected) return;
  const list = due(items, sent, Date.now(), { quietFrom: cfg.quietFrom, quietTo: cfg.quietTo });
  for (const { item, kind } of list) {
    const num = normPhone(item.phone), key = keyOf(item);
    const text = messageFor(kind, item, cfg.salon);
    const stamp = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(',', '');
    let mark;
    try {
      const [res] = await sock.onWhatsApp(num);
      if (!res?.exists) {
        mark = 'нет WhatsApp';
      } else if (cfg.dryRun) {
        log('[DRY_RUN] было бы отправлено', item.name, '+' + num, kind, '\n' + text);
        mark = null;
      } else {
        await sock.sendMessage(res.jid, { text });
        mark = `${KINDS[kind].label} ✓ ${stamp}`;
        reminded.set(num, { name: item.name, until: Date.now() + 2 * 24 * 3600e3 });
        log('Отправлено', kind, item.date, item.time, item.name);
      }
    } catch (e) {
      log('Ошибка отправки', item.name, e.message);
      continue; // попробуем в следующий раз
    }
    if (mark === null) continue;
    sent[key] = { ...(sent[key] || {}), [kind]: Date.now() };
    if (mark === 'нет WhatsApp') for (const k of Object.keys(KINDS)) sent[key][k] = Date.now();
    saveSent(sent);
    await api('mark', { row: item.row, phone: num, text: mark }).catch((e) => log('mark failed:', e.message));
    await sleep(15000 + Math.random() * 30000); // пауза между сообщениями, чтобы не выглядеть как рассылка
  }
}

async function main() {
  if (LINK) {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    log('Подключение номера…');
  } else {
    log('Бот запущен. Опрос таблицы каждые', cfg.pollMin, 'мин', cfg.dryRun ? '(DRY_RUN: клиентам не пишем)' : '');
  }
  await connect();
  if (LINK) return;
  let busy = false;
  const run = async () => { if (busy) return; busy = true; try { await tick(); } finally { busy = false; } };
  setTimeout(run, 20000);
  setInterval(run, cfg.pollMin * 60e3);
}

main().catch((e) => { console.error(e); process.exit(1); });
