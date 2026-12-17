/**
 * SP Damira — заявки с сайта в Google Таблицу + занятое время для онлайн-записи.
 *
 * Как подключить: см. google-sheets/README.md (коротко: Расширения → Apps Script,
 * вставить этот код, Начать развертывание → Веб-приложение, доступ «Все»).
 */

// ===== НАСТРОЙКИ =====
// Сколько клиентов салон может принять в одно и то же время.
// 1 — каждое время занимается одной записью. Если работают несколько мастеров, поставьте их число.
var MAX_PER_SLOT = 4;
// Сколько минут считать занятым, если длительность у записи не указана (например, добавили вручную).
var DEFAULT_MIN = 60;
// Почта для уведомлений о новой заявке. Оставьте '' — уведомлений не будет.
var NOTIFY_EMAIL = '';
// Telegram: токен бота от @BotFather. Группу скрипт найдёт сам — запустите функцию connectTelegram (см. README).
var TG_TOKEN = '';
// ID таблицы — нужно, только если скрипт создан отдельно, а не через «Расширения → Apps Script» в таблице.
var SHEET_ID = '';
// Секрет для мгновенного режима через Cloudflare Worker (см. README). Тот же, что SECRET в Worker. Только здесь, не в репозитории.
var TG_HOOK_SECRET = '';
// Секрет WhatsApp-бота на сервере Oracle (тот же, что WA_SECRET в config.env бота). Только в редакторе, не в репозитории.
var WA_SECRET = '';
// Защита от спама: заявок с одного телефона за 10 минут, всех заявок с сайта за час, дней вперёд для записи.
var MAX_PER_PHONE = 3;
var MAX_PER_HOUR = 40;
var MAX_DAYS_AHEAD = 120;
// =====================

var SHEET_NAME = 'Заявки';
var HEADERS = ['Создана', 'Дата визита', 'Время', 'Длительность, мин', 'Услуги', 'Сумма', 'Имя', 'Телефон', 'Комментарий', 'Напоминание', 'Статус', 'Источник', 'WhatsApp'];
var COL = {created: 0, date: 1, time: 2, min: 3, services: 4, total: 5, name: 6, phone: 7, comment: 8, remind: 9, status: 10, source: 11, wa: 12};
// Записи с таким статусом не занимают время (регистр не важен).
var FREE_STATUSES = ['отменена', 'отмена', 'отменено'];

function ss_() { return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME, 0);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#f3e6d6');
    sh.setFrozenRows(1);
    sh.getRange('B:C').setNumberFormat('@'); // дата и время — текстом, чтобы Таблица их не переделывала
    sh.setColumnWidths(1, HEADERS.length, 130);
    sh.setColumnWidth(5, 260);
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(['Новая', 'Подтверждена', 'Занято', 'Отменена'], true).setAllowInvalid(true).build();
    sh.getRange('K2:K').setDataValidation(rule);
  }
  return sh;
}

// Запустите один раз вручную (кнопка «Выполнить»), чтобы создать лист и выдать доступы.
function setup() { sheet_(); }

function tz_() { return ss_().getSpreadsheetTimeZone() || 'Europe/Moscow'; }

// Дата из ячейки → 'yyyy-MM-dd' (понимает и текст «17.12.2026», и дату Таблицы)
function normDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  var s = String(v || '').trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  if ((m = s.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{2,4})/))) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  return '';
}
// Время из ячейки → минуты от полуночи (понимает «14:00», «14.00», время Таблицы)
function normTime_(v) {
  if (v instanceof Date) { var t = Utilities.formatDate(v, tz_(), 'HH:mm').split(':'); return +t[0] * 60 + +t[1]; }
  var m = String(v || '').match(/(\d{1,2})[:.](\d{2})/);
  return m ? +m[1] * 60 + +m[2] : null;
}
// Текст в ячейку без формул: «=…», «+…», «-…», «@…» Таблица иначе посчитает формулой
function safe_(v) { var s = String(v == null ? '' : v); return /^[=+\-@]/.test(s) ? "'" + s : s; }
// Простой счётчик в кэше: не больше limit раз за окно (10 мин для телефона, 60 мин для всех)
function rateOk_(key, limit) {
  var c = CacheService.getScriptCache(), n = parseInt(c.get('rl_' + key), 10) || 0;
  if (n >= limit) return false;
  c.put('rl_' + key, String(n + 1), key === 'all' ? 3600 : 600);
  return true;
}
function pad_(n) { return ('0' + n).slice(-2); }
function hhmm_(min) { return pad_(Math.floor(min / 60)) + ':' + pad_(min % 60); }

// Все записи, которые занимают время: [{date, start, min}]
function bookings_(fromDate) {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var rows = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var out = [];
  rows.forEach(function (r) {
    var status = String(r[COL.status] || '').trim().toLowerCase();
    if (FREE_STATUSES.indexOf(status) >= 0) return;
    var date = normDate_(r[COL.date]), start = normTime_(r[COL.time]);
    if (!date || start === null || (fromDate && date < fromDate)) return;
    var min = parseInt(r[COL.min], 10);
    out.push({date: date, start: start, min: min > 0 ? min : DEFAULT_MIN});
  });
  return out;
}

function overlaps_(list, date, start, min) {
  var n = 0;
  list.forEach(function (b) { if (b.date === date && start < b.start + b.min && b.start < start + min) n++; });
  return n >= MAX_PER_SLOT;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// GET — занятое время (без имён и телефонов): {ok, cap, busy:[{date:'2026-12-17', start:'10:00', min:120}]}
function doGet(e) {
  var today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  var busy = bookings_(today).map(function (b) { return {date: b.date, start: hhmm_(b.start), min: b.min}; });
  return json_({ok: true, cap: MAX_PER_SLOT, busy: busy});
}

// POST — новая заявка. Тело — JSON.
function doPost(e) {
  var d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ok: false, error: 'bad_json'}); }
  if (d.tg_secret !== undefined) return tgHook_(d);
  if (d.wa_secret !== undefined) return waHook_(d);
  if (d.website) return json_({ok: true}); // скрытое поле-ловушка: его заполняют только спам-боты
  var name = String(d.name || '').slice(0, 100).trim(), phone = String(d.phone || '').slice(0, 40).trim();
  if (!name || !phone) return json_({ok: false, error: 'no_contacts'});
  var digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return json_({ok: false, error: 'bad_phone'});
  if (d.date) {
    var dd = normDate_(d.date), today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
    var maxDay = Utilities.formatDate(new Date(Date.now() + MAX_DAYS_AHEAD * 864e5), tz_(), 'yyyy-MM-dd');
    if (!dd || dd < today || dd > maxDay) return json_({ok: false, error: 'bad_date'});
  }
  if (!rateOk_('p' + digits, MAX_PER_PHONE) || !rateOk_('all', MAX_PER_HOUR)) return json_({ok: false, error: 'too_many'});

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var date = normDate_(d.date), start = normTime_(d.time), min = parseInt(d.min, 10) || 0;
    if (date && start !== null && overlaps_(bookings_(date), date, start, min || DEFAULT_MIN)) {
      return json_({ok: false, error: 'busy'});
    }
    var row = [];
    row[COL.created] = Utilities.formatDate(new Date(), tz_(), 'dd.MM.yyyy HH:mm');
    row[COL.date] = date;
    row[COL.time] = start !== null ? hhmm_(start) : '';
    row[COL.min] = min || '';
    row[COL.services] = safe_(String(d.services || '').slice(0, 500));
    row[COL.total] = safe_(String(d.total || '').slice(0, 60));
    row[COL.name] = safe_(name);
    row[COL.phone] = "'" + phone; // апостроф — чтобы «+7…» не превратился в формулу
    row[COL.comment] = safe_(String(d.comment || '').slice(0, 500));
    row[COL.remind] = safe_(String(d.remind || '').slice(0, 60));
    row[COL.status] = 'Новая';
    row[COL.source] = safe_(String(d.source || 'Сайт').slice(0, 60));
    sheet_().appendRow(row);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  try { tgSend_(tgText_(d, date, start !== null ? hhmm_(start) : '', name, phone)); } catch (err) {}

  if (NOTIFY_EMAIL) {
    try {
      MailApp.sendEmail(NOTIFY_EMAIL, 'Новая заявка с сайта: ' + name,
        [d.date ? 'Визит: ' + date + ' ' + d.time : 'Без даты (просят перезвонить)', 'Услуги: ' + (d.services || '—'),
         'Имя: ' + name, 'Телефон: ' + phone, d.comment ? 'Комментарий: ' + d.comment : ''].join('\n') +
        '\n\n' + ss_().getUrl());
    } catch (err) {}
  }
  return json_({ok: true});
}

// ===== TELEGRAM =====
function tgChat_() { return PropertiesService.getScriptProperties().getProperty('TG_CHAT_ID'); }

function tgApi_(method, payload) {
  var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + TG_TOKEN + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true
  });
  return JSON.parse(r.getContentText());
}

function tgSend_(text) {
  if (!TG_TOKEN || !tgChat_()) return;
  tgApi_('sendMessage', {chat_id: tgChat_(), text: text, disable_web_page_preview: true});
}

function tgText_(d, date, time, name, phone) {
  var when = date ? date.split('-').reverse().join('.') + (time ? ' в ' + time : '') : 'без даты — просят перезвонить';
  return [
    '🌿 Новая заявка с сайта',
    'Визит: ' + when + (d.min ? ' (' + d.min + ' мин)' : ''),
    d.services ? 'Услуги: ' + d.services : '',
    d.total ? 'Сумма: ' + d.total : '',
    'Имя: ' + name,
    'Телефон: ' + phone,
    d.comment ? 'Комментарий: ' + d.comment : '',
    d.remind ? 'Напоминание: ' + d.remind : '',
    'Источник: ' + (d.source || 'Сайт')
  ].filter(String).join('\n');
}

// Запустите вручную после того, как добавили бота в группу и написали в группе любое сообщение.
// Скрипт найдёт группу, запомнит её и пришлёт туда тестовое сообщение.
function connectTelegram() {
  if (!TG_TOKEN) throw new Error('Сначала вставьте токен бота в TG_TOKEN в начале кода и сохраните.');
  var res = tgApi_('getUpdates', {allowed_updates: ['message', 'my_chat_member', 'channel_post']});
  if (!res.ok) throw new Error('Telegram не принял токен: ' + res.description);
  var chat = null;
  (res.result || []).forEach(function (u) {
    var c = (u.my_chat_member || u.message || u.channel_post || {}).chat;
    if (c && c.type !== 'private') chat = c;
  });
  if (!chat) throw new Error('Группа не найдена. Добавьте бота в группу (или удалите и добавьте заново), напишите в группе /start и запустите ещё раз.');
  PropertiesService.getScriptProperties().setProperty('TG_CHAT_ID', String(chat.id));
  tgSend_('✅ Бот подключён: заявки с сайта SP Damira будут приходить сюда.');
  Logger.log('Подключена группа: ' + chat.title + ' (' + chat.id + ')');
}

// ===== ЗАПИСЬ ЧЕРЕЗ TELEGRAM-БОТА =====
// Бот раз в минуту забирает новые сообщения из группы. Включается один раз функцией setupBot.
// В группе: /new — шаблон записи; заполненный шаблон — запись в таблицу; /today, /tomorrow — список записей.

function setupBot() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'pollTelegram') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pollTelegram').timeBased().everyMinutes(1).create();
  tgApi_('setMyCommands', {commands: [
    {command: 'new', description: 'Добавить запись кнопками'},
    {command: 'template', description: 'Добавить запись шаблоном'},
    {command: 'today', description: 'Записи на сегодня'},
    {command: 'tomorrow', description: 'Записи на завтра'},
    {command: 'wa', description: 'Состояние WhatsApp-напоминаний'},
    {command: 'walink', description: 'Подключить номер WhatsApp: /walink 7980… — по коду, без номера — QR'},
    {command: 'help', description: 'Как пользоваться'}
  ]});
  pollTelegram();
  tgSend_('🤖 Бот принимает записи. /new — запись кнопками, /template — шаблоном.');
}

function pollTelegram() {
  if (!TG_TOKEN || !tgChat_()) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var offset = Number(props.getProperty('TG_OFFSET') || 0);
    var res = tgApi_('getUpdates', {offset: offset, timeout: 0, allowed_updates: ['message', 'callback_query', 'my_chat_member']});
    if (!res.ok) return;
    (res.result || []).forEach(function (u) {
      offset = u.update_id + 1;
      props.setProperty('TG_OFFSET', String(offset));
      tgProcess_(u);
    });
  } finally { lock.releaseLock(); }
}

// Одно событие Telegram (сообщение или нажатие кнопки)
function tgProcess_(u) {
  if (u.callback_query) {
    var q = u.callback_query;
    if (!q.message || String(q.message.chat.id) !== String(tgChat_())) return;
    try { wzCallback_(q); } catch (err) { tgApi_('answerCallbackQuery', {callback_query_id: q.id, text: 'Ошибка: ' + err.message, show_alert: true}); }
    return;
  }
  var m = u.message;
  if (!m || !m.text || String(m.chat.id) !== String(tgChat_())) return;
  try { if (!wzText_(m)) tgHandle_(m); } catch (err) { tgReply_(m, '⚠️ Ошибка: ' + err.message); }
}

// Мгновенный режим: Telegram → Cloudflare Worker → сюда. Worker подписывает запрос секретом.
function tgHook_(d) {
  if (!TG_HOOK_SECRET || d.tg_secret !== TG_HOOK_SECRET) return json_({ok: false, error: 'forbidden'});
  if (d.set_webhook) {
    return json_(tgApi_('setWebhook', {url: d.set_webhook, secret_token: TG_HOOK_SECRET,
      allowed_updates: ['message', 'callback_query', 'my_chat_member']}));
  }
  if (d.webhook_info) return json_(tgApi_('getWebhookInfo', {}));
  var u = d.tg_update;
  if (!u || !u.update_id || !TG_TOKEN || !tgChat_()) return json_({ok: true});
  var cache = CacheService.getScriptCache();
  if (cache.get('upd_' + u.update_id)) return json_({ok: true}); // повтор — уже обработали
  cache.put('upd_' + u.update_id, '1', 21600);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { tgProcess_(u); } finally { lock.releaseLock(); }
  return json_({ok: true});
}

function tgReply_(m, text) {
  tgApi_('sendMessage', {chat_id: m.chat.id, text: text, reply_to_message_id: m.message_id, disable_web_page_preview: true});
}

var TG_TEMPLATE = 'Дата: 20.12\nВремя: 14:00\nДлительность: 120\nУслуга: SPA-отдых\nИмя: Анна\nТелефон: +7 900 123-45-67\nКомментарий: ';

function tgHandle_(m) {
  var text = m.text.trim();
  var cmd = (text.match(/^\/(\w+)/) || [])[1];
  if (cmd) cmd = cmd.toLowerCase();
  if (cmd === 'new' || cmd === 'add') return wzStart_(m);
  if (cmd === 'template' || cmd === 'start' || cmd === 'help') {
    return tgReply_(m, (cmd === 'template' ? '' : '/new — запись кнопками (дата → услуга → время → имя → телефон).\n\nИли шаблоном. ') + 'Скопируйте шаблон, замените данные и отправьте сюда одним сообщением ' +
      '(обязательно: дата, время, имя; длительность в минутах, по умолчанию ' + DEFAULT_MIN + '):\n\n' + TG_TEMPLATE +
      '\n\n/today — записи на сегодня, /tomorrow — на завтра.');
  }
  if (cmd === 'wa') return tgReply_(m, waStatus_());
  if (cmd === 'walink') {
    // /walink — QR-код; /walink 79800996391 — код из 8 символов для привязки по номеру (удобнее, не меняется каждые 20 с)
    var ph = text.replace(/^\/\w+(@\w+)?/, '').replace(/\D/g, '');
    if (ph.length === 11 && ph[0] === '8') ph = '7' + ph.slice(1);
    if (ph.length === 10 && ph[0] === '9') ph = '7' + ph;
    var byPhone = ph.length >= 10 && ph.length <= 15;
    PropertiesService.getScriptProperties().setProperty('WA_RELINK', byPhone ? ph : '1');
    return tgReply_(m, byPhone
      ? 'Ок, в течение минуты бот пришлёт сюда код для привязки номера +' + ph + '.'
      : 'Ок, в течение минуты бот пришлёт сюда QR-код. Удобнее по коду: /walink и номер телефона, например /walink 79800996391');
  }
  if (cmd === 'today' || cmd === 'tomorrow') {
    var d = new Date(); if (cmd === 'tomorrow') d.setDate(d.getDate() + 1);
    return tgReply_(m, tgDayList_(Utilities.formatDate(d, tz_(), 'yyyy-MM-dd')));
  }
  if (!/дата\s*:/i.test(text) || !/время\s*:/i.test(text)) return; // обычная переписка — не трогаем

  var f = tgParse_(text);
  if (!f.date) return tgReply_(m, 'Не понял дату. Пример: «Дата: 20.12» или «Дата: 20.12.2026».');
  if (f.start === null) return tgReply_(m, 'Не понял время. Пример: «Время: 14:00».');
  if (!f.name) return tgReply_(m, 'Укажите имя: «Имя: Анна».');
  if (!tgAdd_(f, m.from)) {
    return tgReply_(m, '⛔ ' + tgWhen_(f) + ' уже занято (' + MAX_PER_SLOT + ' записи). Если всё равно нужно — добавьте строку в таблицу вручную.');
  }
  tgReply_(m, '✅ Записал: ' + tgWhen_(f) + ', ' + f.name + (f.services ? ', ' + f.services : '') + '.');
}

// Запись в таблицу из Telegram. false — время занято.
function tgAdd_(f, from) {
  var who = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'администратор';
  if (overlaps_(bookings_(f.date), f.date, f.start, f.min)) return false;
  var row = [];
  row[COL.created] = Utilities.formatDate(new Date(), tz_(), 'dd.MM.yyyy HH:mm');
  row[COL.date] = f.date;
  row[COL.time] = hhmm_(f.start);
  row[COL.min] = f.min;
  row[COL.services] = safe_(f.services);
  row[COL.total] = safe_(f.total);
  row[COL.name] = safe_(f.name);
  row[COL.phone] = f.phone ? "'" + f.phone : '';
  row[COL.comment] = safe_(f.comment);
  row[COL.remind] = '';
  row[COL.status] = 'Подтверждена';
  row[COL.source] = safe_('Telegram: ' + who);
  sheet_().appendRow(row);
  SpreadsheetApp.flush();
  return true;
}

function tgWhen_(f) { return f.date.split('-').reverse().join('.') + ' в ' + hhmm_(f.start) + ' (' + f.min + ' мин)'; }

function tgParse_(text) {
  var get = function (re) { var mm = text.match(re); return mm ? mm[1].trim() : ''; };
  var f = {
    services: get(/(?:услуг[аи]|программа)\s*:\s*(.*)/i),
    name: get(/имя\s*:\s*(.*)/i),
    phone: get(/телефон\s*:\s*(.*)/i),
    comment: get(/комментарий\s*:\s*(.*)/i),
    total: get(/сумма\s*:\s*(.*)/i)
  };
  f.start = normTime_(get(/время\s*:\s*(.*)/i));
  f.min = parseInt(get(/длительность\s*:\s*(\d+)/i), 10) || DEFAULT_MIN;
  var ds = get(/дата\s*:\s*(.*)/i), dm;
  if ((dm = ds.match(/^(\d{1,2})[.\/](\d{1,2})$/))) { // без года — ближайшая такая дата
    var now = new Date(), y = now.getFullYear();
    var iso = y + '-' + pad_(dm[2]) + '-' + pad_(dm[1]);
    if (iso < Utilities.formatDate(now, tz_(), 'yyyy-MM-dd')) iso = (y + 1) + '-' + pad_(dm[2]) + '-' + pad_(dm[1]);
    f.date = iso;
  } else if (/^сегодня/i.test(ds) || /^завтра/i.test(ds)) {
    var d = new Date(); if (/^завтра/i.test(ds)) d.setDate(d.getDate() + 1);
    f.date = Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
  } else {
    f.date = normDate_(ds);
  }
  return f;
}

function tgDayList_(date) {
  var sh = sheet_(), last = sh.getLastRow();
  var title = '📅 ' + date.split('-').reverse().join('.');
  if (last < 2) return title + ': записей нет.';
  var rows = sh.getRange(2, 1, last - 1, HEADERS.length).getValues().filter(function (r) {
    return normDate_(r[COL.date]) === date && FREE_STATUSES.indexOf(String(r[COL.status] || '').trim().toLowerCase()) < 0;
  }).sort(function (a, b) { return normTime_(a[COL.time]) - normTime_(b[COL.time]); });
  if (!rows.length) return title + ': записей нет.';
  return title + ':\n' + rows.map(function (r) {
    var t = normTime_(r[COL.time]);
    return (t === null ? '—' : hhmm_(t)) + ' · ' + r[COL.name] + (r[COL.services] ? ' · ' + r[COL.services] : '') + (r[COL.phone] ? ' · ' + r[COL.phone] : '');
  }).join('\n');
}


// ===== ЗАПИСЬ КНОПКАМИ (/new) =====
// Время, которое бот предлагает кнопками: с WZ_FROM до WZ_TO с шагом WZ_STEP минут.
var WZ_FROM = '09:00', WZ_TO = '21:00', WZ_STEP = 30;
// Услуги для кнопок: название, минуты, цена (как на сайте).
var WZ_SERVICES = [
  ['Полное расслабление', 125, 5000], ['SPA-отдых', 120, 3500], ['Полное обновление', 120, ''],
  ['Лимфодренажный массаж', 55, 2500], ['Антицеллюлитный массаж', 50, 3000], ['Массаж для беременных', 55, 2000],
  ['Массаж спины', 35, 1000], ['Массаж шеи', 35, 1200], ['SPA-массаж головы', 35, 999],
  ['Скульптурный массаж лица', 55, 2500], ['Буккальный массаж', 40, 1800], ['Другое', DEFAULT_MIN, '']
];
var WZ_DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function wzKey_(chat, user) { return 'wz_' + chat + '_' + user; }
function wzGet_(chat, user) { var v = CacheService.getScriptCache().get(wzKey_(chat, user)); return v ? JSON.parse(v) : null; }
function wzPut_(chat, user, st) { CacheService.getScriptCache().put(wzKey_(chat, user), JSON.stringify(st), 3600); }
function wzDel_(chat, user) { CacheService.getScriptCache().remove(wzKey_(chat, user)); }
function wzBtn_(text, data) { return {text: text, callback_data: 'w|' + data}; }
function wzRows_(btns, n) { var out = []; for (var i = 0; i < btns.length; i += n) out.push(btns.slice(i, i + n)); return out; }
function wzCancelRow_() { return [wzBtn_('❌ Отмена', 'x')]; }
function wzDateText_(iso) { return iso.split('-').reverse().slice(0, 2).join('.'); }

function wzSummary_(st) {
  var s = [];
  if (st.date) s.push('📅 ' + st.date.split('-').reverse().join('.'));
  if (st.svc !== undefined && st.svc !== null) s.push('💆 ' + WZ_SERVICES[st.svc][0] + ' (' + st.min + ' мин' + (WZ_SERVICES[st.svc][2] ? ', ' + WZ_SERVICES[st.svc][2] + ' ₽' : '') + ')');
  if (st.start !== undefined && st.start !== null) s.push('🕐 ' + hhmm_(st.start));
  if (st.name) s.push('👤 ' + st.name);
  if (st.phone) s.push('📞 ' + st.phone);
  return s.length ? s.join('\n') + '\n\n' : '';
}

// Экран шага: текст + кнопки
function wzView_(st) {
  var head = '➕ Новая запись (' + st.who + ')\n' + wzSummary_(st), kb;
  if (st.step === 'date') {
    var btns = [];
    for (var i = 0; i < 14; i++) {
      var d = new Date(); d.setDate(d.getDate() + i);
      var iso = Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
      var label = i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : WZ_DAYS[Number(Utilities.formatDate(d, tz_(), 'u')) % 7] + ' ' + wzDateText_(iso);
      btns.push(wzBtn_(label, 'd|' + iso));
    }
    kb = wzRows_(btns, 3).concat([wzCancelRow_()]);
    return {text: head + 'Выберите дату:', kb: kb};
  }
  if (st.step === 'svc') {
    kb = WZ_SERVICES.map(function (s, i) { return [wzBtn_(s[0] + ' · ' + s[1] + ' мин' + (s[2] ? ' · ' + s[2] + ' ₽' : ''), 's|' + i)]; });
    kb.push([wzBtn_('⬅️ Назад', 'b'), wzBtn_('❌ Отмена', 'x')]);
    return {text: head + 'Выберите услугу:', kb: kb};
  }
  if (st.step === 'time') {
    var list = bookings_(st.date), from = normTime_(WZ_FROM), to = normTime_(WZ_TO), tb = [];
    var nowMin = -1;
    if (st.date === Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd')) nowMin = normTime_(Utilities.formatDate(new Date(), tz_(), 'HH:mm'));
    for (var t = from; t <= to; t += WZ_STEP) {
      if (t <= nowMin) continue;
      tb.push(overlaps_(list, st.date, t, st.min) ? wzBtn_('⛔ ' + hhmm_(t), 'f') : wzBtn_(hhmm_(t), 't|' + t));
    }
    kb = wzRows_(tb, 4).concat([[wzBtn_('⬅️ Назад', 'b'), wzBtn_('❌ Отмена', 'x')]]);
    return {text: head + (tb.length ? 'Выберите время (⛔ — уже ' + MAX_PER_SLOT + ' записи):' : 'На этот день свободного времени нет.'), kb: kb};
  }
  if (st.step === 'name') return {text: head + '✍️ Напишите имя клиента следующим сообщением.', kb: [[wzBtn_('⬅️ Назад', 'b'), wzBtn_('❌ Отмена', 'x')]]};
  if (st.step === 'phone') return {text: head + '✍️ Напишите телефон клиента следующим сообщением (или нажмите «Без телефона»).', kb: [[wzBtn_('Без телефона', 'p')], [wzBtn_('⬅️ Назад', 'b'), wzBtn_('❌ Отмена', 'x')]]};
  return {text: head + 'Всё верно?', kb: [[wzBtn_('✅ Записать', 'ok')], [wzBtn_('⬅️ Назад', 'b'), wzBtn_('❌ Отмена', 'x')]]};
}

var WZ_ORDER = ['date', 'svc', 'time', 'name', 'phone', 'confirm'];

// Показать шаг: новым сообщением (fresh) или правкой текущего
function wzShow_(chat, user, st, fresh) {
  var v = wzView_(st), markup = {inline_keyboard: v.kb};
  if (!fresh && st.msg) {
    var r = tgApi_('editMessageText', {chat_id: chat, message_id: st.msg, text: v.text, reply_markup: markup});
    if (r.ok || /not modified/.test(r.description || '')) { wzPut_(chat, user, st); return; }
  }
  var res = tgApi_('sendMessage', {chat_id: chat, text: v.text, reply_markup: markup});
  if (res.ok) st.msg = res.result.message_id;
  wzPut_(chat, user, st);
}

function wzStart_(m) {
  var who = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') || 'администратор';
  wzShow_(m.chat.id, m.from.id, {step: 'date', who: who}, true);
}

function wzCallback_(q) {
  var chat = q.message.chat.id, user = q.from.id, parts = String(q.data || '').split('|');
  var ans = function (text, alert) { tgApi_('answerCallbackQuery', {callback_query_id: q.id, text: text || '', show_alert: !!alert}); };
  if (parts[0] !== 'w') return ans();
  var st = wzGet_(chat, user);
  if (!st || st.msg !== q.message.message_id) return ans('Эта запись устарела или её начал другой сотрудник. Отправьте /new.', true);
  var a = parts[1];
  if (a === 'x') {
    wzDel_(chat, user);
    tgApi_('editMessageText', {chat_id: chat, message_id: st.msg, text: '❌ Запись отменена.'});
    return ans('Отменено');
  }
  if (a === 'f') return ans('Это время занято', false);
  if (a === 'b') {
    var i = WZ_ORDER.indexOf(st.step);
    st.step = WZ_ORDER[Math.max(0, i - 1)];
    if (st.step === 'time') st.start = null;
    wzShow_(chat, user, st); return ans();
  }
  if (a === 'd') { st.date = parts[2]; st.step = 'svc'; }
  else if (a === 's') { st.svc = Number(parts[2]); st.min = WZ_SERVICES[st.svc][1]; st.step = 'time'; }
  else if (a === 't') { st.start = Number(parts[2]); st.step = 'name'; }
  else if (a === 'p') { st.phone = ''; st.step = 'confirm'; }
  else if (a === 'ok') {
    var svc = WZ_SERVICES[st.svc];
    var f = {date: st.date, start: st.start, min: st.min, services: svc[0] === 'Другое' ? '' : svc[0], total: svc[2] ? svc[2] + ' ₽' : '',
             name: st.name, phone: st.phone || '', comment: ''};
    if (!tgAdd_(f, q.from)) { st.step = 'time'; st.start = null; wzShow_(chat, user, st); return ans('Пока выбирали, это время заняли. Выберите другое.', true); }
    wzDel_(chat, user);
    tgApi_('editMessageText', {chat_id: chat, message_id: st.msg, text: '✅ Записано (' + st.who + ')\n' + wzSummary_(st).trim()});
    return ans('Записано');
  }
  wzShow_(chat, user, st);
  ans();
}

// Текст, который ждёт мастер (имя/телефон). true — сообщение обработано.
function wzText_(m) {
  if (/^\//.test(m.text)) return false;
  var st = wzGet_(m.chat.id, m.from.id);
  if (!st || (st.step !== 'name' && st.step !== 'phone')) return false;
  var t = m.text.trim();
  if (st.step === 'name') { st.name = t.slice(0, 100); st.step = 'phone'; }
  else {
    var digits = t.replace(/\D/g, '');
    if (t !== '-' && (digits.length < 10 || digits.length > 15)) { tgReply_(m, 'Не похоже на телефон. Напишите номер, например +7 900 123-45-67, или «-», если без телефона.'); return true; }
    st.phone = t === '-' ? '' : t.slice(0, 40); st.step = 'confirm';
  }
  wzShow_(m.chat.id, m.from.id, st, true); // новым сообщением, чтобы кнопки были внизу чата
  return true;
}

// ===== WHATSAPP-НАПОМИНАНИЯ (бот на сервере Oracle) =====
// Бот раз в несколько минут спрашивает записи (wa_list), после отправки отмечает строку (wa_mark),
// а важные события (нужно заново подключить номер, ответ клиента) присылает в Telegram-группу (wa_notify).
function waHook_(d) {
  if (!WA_SECRET || d.wa_secret !== WA_SECRET) return json_({ok: false, error: 'forbidden'});
  var props = PropertiesService.getScriptProperties();
  props.setProperty('WA_SEEN', String(Date.now()));
  if (d.state) props.setProperty('WA_STATE', String(d.state).slice(0, 200));
  var sh = sheet_();
  if (d.action === 'list') {
    if (sh.getRange(1, COL.wa + 1).getValue() !== HEADERS[COL.wa]) {
      sh.getRange(1, COL.wa + 1).setValue(HEADERS[COL.wa]).setFontWeight('bold').setBackground('#f3e6d6');
    }
    var today = Utilities.formatDate(new Date(), 'Europe/Moscow', 'yyyy-MM-dd');
    var until = Utilities.formatDate(new Date(Date.now() + 3 * 864e5), 'Europe/Moscow', 'yyyy-MM-dd');
    var last = sh.getLastRow(), out = [];
    if (last >= 2) {
      sh.getRange(2, 1, last - 1, HEADERS.length).getValues().forEach(function (r, i) {
        var date = normDate_(r[COL.date]), start = normTime_(r[COL.time]);
        if (!date || start === null || date < today || !String(r[COL.phone]).trim()) return;
        if (date > until && !createdRecent_(r[COL.created])) return; // дальние записи — только свежие (для подтверждения)
        out.push({row: i + 2, date: date, time: hhmm_(start), min: parseInt(r[COL.min], 10) || DEFAULT_MIN,
          services: String(r[COL.services] || ''), name: String(r[COL.name] || ''), phone: String(r[COL.phone] || ''),
          remind: String(r[COL.remind] || ''), status: String(r[COL.status] || ''),
          created: createdMs_(r[COL.created]) ? Utilities.formatDate(new Date(createdMs_(r[COL.created])), 'Europe/Moscow', 'dd.MM.yyyy HH:mm') : '', // бот считает по Москве
          wa: String(r[COL.wa] || '')});
      });
    }
    var relinkVal = props.getProperty('WA_RELINK') || '';
    if (relinkVal) props.deleteProperty('WA_RELINK');
    return json_({ok: true, items: out, relink: !!relinkVal, relinkPhone: relinkVal !== '1' ? relinkVal : ''});
  }
  if (d.action === 'mark') {
    var row = parseInt(d.row, 10);
    if (row >= 2 && row <= sh.getLastRow()) {
      var cell = sh.getRange(row, COL.wa + 1), old = String(cell.getValue() || '');
      var phoneNow = String(sh.getRange(row, COL.phone + 1).getValue()).replace(/\D/g, '');
      if (!d.phone || phoneNow.slice(-10) === String(d.phone).replace(/\D/g, '').slice(-10)) {
        cell.setValue(safe_((old ? old + '; ' : '') + String(d.text || '').slice(0, 100)));
      }
    }
    return json_({ok: true});
  }
  if (d.action === 'qr' || d.action === 'qr_done') {
    var old = props.getProperty('WA_QR_MSG');
    if (old) { try { tgApi_('deleteMessage', {chat_id: tgChat_(), message_id: Number(old)}); } catch (err) {} props.deleteProperty('WA_QR_MSG'); }
    if (d.action === 'qr' && d.png && TG_TOKEN && tgChat_()) {
      var blob = Utilities.newBlob(Utilities.base64Decode(String(d.png)), 'image/png', 'whatsapp-qr.png');
      var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + TG_TOKEN + '/sendPhoto', {method: 'post', muteHttpExceptions: true,
        payload: {chat_id: String(tgChat_()), caption: String(d.caption || '').slice(0, 900), photo: blob}});
      var j = JSON.parse(r.getContentText());
      if (j.ok) props.setProperty('WA_QR_MSG', String(j.result.message_id));
    }
    return json_({ok: true});
  }
  if (d.action === 'notify') {
    try { tgSend_('📱 WhatsApp: ' + String(d.text || '').slice(0, 3000)); } catch (err) {}
    return json_({ok: true});
  }
  return json_({ok: true});
}

// Когда создана запись, мс. Колонка «Создано» — дата или строка «dd.MM.yyyy HH:mm» в часовом поясе скрипта.
function createdMs_(v) {
  if (v instanceof Date) return v.getTime();
  var s = String(v || '').trim();
  if (!s) return null;
  try { return Utilities.parseDate(s, tz_(), 'dd.MM.yyyy HH:mm').getTime(); } catch (err) { return null; }
}

// Запись создана меньше 3 часов назад?
function createdRecent_(v) {
  var t = createdMs_(v);
  return t !== null && Date.now() - t < 3 * 3600e3;
}

// /wa в группе: на связи ли бот на сервере
function waStatus_() {
  var props = PropertiesService.getScriptProperties();
  var seen = Number(props.getProperty('WA_SEEN') || 0);
  if (!seen) return 'WhatsApp-бот ещё ни разу не выходил на связь.';
  var ago = Math.round((Date.now() - seen) / 60000);
  return (ago <= 15 ? '✅' : '⚠️') + ' WhatsApp-бот: последняя связь ' + ago + ' мин назад. Состояние: ' + (props.getProperty('WA_STATE') || '—') +
    (ago > 15 ? '\nСервер, похоже, не работает — проверьте VM в Oracle.' : '');
}
