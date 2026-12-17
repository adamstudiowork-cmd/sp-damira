// SP Damira — WhatsApp-напоминания клиентам.
// Каждые POLL_SEC секунд (по умолчанию 30) берёт записи из Google Таблицы (через веб-приложение Apps Script),
// сразу подтверждает новую запись, за сутки и за 2 часа до визита пишет клиенту в WhatsApp, отмечает это в таблице
// и сообщает в Telegram-группу о важном (номер отключился, клиент ответил).
//
//   node bot.js                         обычная работа (запускает systemd). Если номер не подключён —
//                                       QR-код приходит картинкой в Telegram-группу; новый QR — /walink в группе
//   node bot.js --link                  подключить заново, QR ещё и в терминале
//   node bot.js --link --phone 7980...  подключить по коду из 8 символов вместо QR

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import QR from 'qrcode';
import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers } from 'baileys';
import { due, confirmDue, CONFIRM, keyOf, KINDS, messageFor, normPhone, pruneSent } from './logic.js';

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
  pollSec: Math.max(15, Number(process.env.POLL_SEC || 30)),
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
const cliPhone = args.includes('--phone') ? normPhone(args[args.indexOf('--phone') + 1]) : '';
let pairPhone = cliPhone; // номер для привязки по коду вместо QR (/walink 7980… в группе)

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
// Подключение номера: бот присылает QR-код картинкой в Telegram-группу (по одному, старый удаляется).
// Если за 10 минут не отсканировали — пауза; новый QR по команде /walink в группе.
let sock = null, connected = false, linking = false, linkDeadline = 0, stopped = false;
const isLinked = () => { try { return !!JSON.parse(fs.readFileSync(path.join(AUTH_DIR, 'creds.json'), 'utf8')).me; } catch { return false; } };

async function startLinking(phone = '') {
  if (linking) return;
  pairPhone = normPhone(phone) || cliPhone;
  try { sock?.end(undefined); } catch {}
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  linking = true; linkDeadline = Date.now() + 10 * 60e3; waState = 'ждёт QR';
  log('Подключение номера: жду скан QR');
  await connect();
}

async function stopLinking(reason) {
  linking = false; stopped = true;
  try { sock?.end(undefined); } catch {}
  await api('qr_done').catch(() => {});
  waState = 'номер не подключён';
  if (!fs.existsSync(UNLINKED_FLAG)) {
    fs.writeFileSync(UNLINKED_FLAG, '1');
    await notify(reason + ' Чтобы получить новый QR-код, напишите в группе /walink');
  }
}

async function connect() {
  stopped = false;
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* возьмём встроенную */ }
  const s = makeWASocket({
    auth: state,
    ...(version ? { version } : {}),
    browser: Browsers.ubuntu('SP Damira'),
    logger: pino({ level: 'warn' }),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock = s;
  s.ev.on('creds.update', saveCreds);

  let pairingAsked = false;
  s.ev.on('connection.update', async (u) => {
    if (s !== sock) return; // событие старого сокета
    if (u.qr) {
      if (!linking) { stopped = true; s.end(undefined); return; }
      if (Date.now() > linkDeadline) return stopLinking('⏳ QR-код для WhatsApp так и не отсканировали.');
      if (pairPhone) {
        if (!pairingAsked) {
          pairingAsked = true;
          await api('qr_done').catch(() => {});
          let code;
          try { code = await s.requestPairingCode(pairPhone); } catch (e) {
            log('Код не получен:', e.message);
            return stopLinking(`⚠️ не удалось получить код для +${pairPhone} (${e.message}).`);
          }
          code = String(code).replace(/^(.{4})(.{4})$/, '$1-$2');
          console.log(`\nКод для подключения: ${code}\nWhatsApp → Связанные устройства → Привязка устройства → «Привязать по номеру телефона».\n`);
          await notify(`🔑 код для привязки номера +${pairPhone}: ${code}\n\nНа телефоне с этим номером: WhatsApp → Настройки → Связанные устройства → Привязка устройства → внизу «Привязать по номеру телефона» → введите код. Код действует несколько минут; если не успели — /walink ${pairPhone}`);
        }
        return;
      }
      if (LINK) qrcode.generate(u.qr, { small: true });
      try {
        const png = await QR.toBuffer(u.qr, { width: 480, margin: 2 });
        await api('qr', { png: png.toString('base64'),
          caption: 'Подключение WhatsApp-бота SP Damira. На телефоне салона: WhatsApp → Настройки → Связанные устройства → Привязка устройства → наведите камеру на этот код. Код обновляется каждые 20 секунд.' });
      } catch (e) { log('QR в Telegram не ушёл:', e.message); }
    }
    if (u.connection === 'open') {
      connected = true; waState = 'подключён';
      log('WhatsApp подключён как', s.user?.id);
      if (linking) {
        linking = false;
        fs.rmSync(UNLINKED_FLAG, { force: true });
        await api('qr_done').catch(() => {});
        await notify('✅ номер подключён, напоминания клиентам включены.');
        if (LINK) { console.log('\n✅ Номер подключён.\n'); await sleep(3000); process.exit(0); }
      }
    }
    if (u.connection === 'close') {
      connected = false;
      const code = u.lastDisconnect?.error?.output?.statusCode;
      log('WhatsApp отключился, код', code);
      if (stopped) return;
      if (code === DisconnectReason.loggedOut) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        if (linking) { linking = false; return startLinking(); }
        waState = 'номер отвязан';
        if (!fs.existsSync(UNLINKED_FLAG)) {
          fs.writeFileSync(UNLINKED_FLAG, '1');
          await notify('⚠️ номер отвязан от бота (вышли на телефоне или WhatsApp сбросил сессию). Напоминания не отправляются. Напишите в группе /walink — придёт новый QR-код.');
        }
        return;
      }
      waState = linking ? 'ждёт QR' : 'переподключение';
      setTimeout(() => { if (s === sock && !stopped) connect(); }, code === DisconnectReason.restartRequired ? 500 : 5000);
    }
  });

  // Ответы клиентов, которым мы недавно писали, — в Telegram-группу
  s.ev.on('messages.upsert', async ({ messages, type }) => {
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
  let items, res;
  try { res = await api('list'); items = res.items; } catch (e) { log('Таблица недоступна:', e.message); return; }
  if (res.relink) { fs.rmSync(UNLINKED_FLAG, { force: true }); linking = false; await startLinking(res.relinkPhone || ''); return; }
  pruneSent(sent, Date.now());
  if (!connected) return;
  const now = Date.now();
  const list = [...confirmDue(items, sent, now), ...due(items, sent, now, { quietFrom: cfg.quietFrom, quietTo: cfg.quietTo })];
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
        mark = `${(KINDS[kind] || CONFIRM).label} ✓ ${stamp}`;
        reminded.set(num, { name: item.name, until: Date.now() + 2 * 24 * 3600e3 });
        log('Отправлено', kind, item.date, item.time, item.name);
      }
    } catch (e) {
      log('Ошибка отправки', item.name, e.message);
      continue; // попробуем в следующий раз
    }
    if (mark === null) continue;
    sent[key] = { ...(sent[key] || {}), [kind]: Date.now() };
    if (mark === 'нет WhatsApp') for (const k of [...Object.keys(KINDS), 'confirm']) sent[key][k] = Date.now();
    saveSent(sent);
    await api('mark', { row: item.row, phone: num, text: mark }).catch((e) => log('mark failed:', e.message));
    if (kind === 'confirm' && mark !== 'нет WhatsApp') await notify(`✅ подтверждение записи отправлено: ${item.name}, ${item.date.split('-').reverse().join('.')} ${item.time}`);
    await sleep(15000 + Math.random() * 30000); // пауза между сообщениями, чтобы не выглядеть как рассылка
  }
}

async function main() {
  log('Бот запущен. Опрос таблицы каждые', cfg.pollSec, 'с', cfg.dryRun ? '(DRY_RUN: клиентам не пишем)' : '');
  if (LINK) await startLinking();
  else if (!isLinked()) {
    // Номер не подключён: если в группе просили /walink с номером — сразу код, иначе QR
    const r = await api('list').catch(() => null);
    await startLinking(r?.relinkPhone || '');
  }
  else { waState = 'подключение'; await connect(); }
  if (LINK) return;
  let busy = false;
  const run = async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { log('tick:', e.message); } finally { busy = false; } };
  setTimeout(run, 20000);
  setInterval(run, cfg.pollSec * 1e3);
}

main().catch((e) => { console.error(e); process.exit(1); });
