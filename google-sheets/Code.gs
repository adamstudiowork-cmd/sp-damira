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
// Защита от спама: заявок с одного телефона за 10 минут, всех заявок с сайта за час, дней вперёд для записи.
var MAX_PER_PHONE = 3;
var MAX_PER_HOUR = 40;
var MAX_DAYS_AHEAD = 120;
// =====================

var SHEET_NAME = 'Заявки';
var HEADERS = ['Создана', 'Дата визита', 'Время', 'Длительность, мин', 'Услуги', 'Сумма', 'Имя', 'Телефон', 'Комментарий', 'Напоминание', 'Статус', 'Источник'];
var COL = {created: 0, date: 1, time: 2, min: 3, services: 4, total: 5, name: 6, phone: 7, comment: 8, remind: 9, status: 10, source: 11};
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
    {command: 'new', description: 'Добавить запись'},
    {command: 'today', description: 'Записи на сегодня'},
    {command: 'tomorrow', description: 'Записи на завтра'},
    {command: 'help', description: 'Как пользоваться'}
  ]});
  pollTelegram();
  tgSend_('🤖 Бот принимает записи. Отправьте /new, чтобы получить шаблон.');
}

function pollTelegram() {
  if (!TG_TOKEN || !tgChat_()) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var offset = Number(props.getProperty('TG_OFFSET') || 0);
    var res = tgApi_('getUpdates', {offset: offset, timeout: 0, allowed_updates: ['message', 'my_chat_member']});
    if (!res.ok) return;
    (res.result || []).forEach(function (u) {
      offset = u.update_id + 1;
      props.setProperty('TG_OFFSET', String(offset));
      var m = u.message;
      if (!m || !m.text || String(m.chat.id) !== String(tgChat_())) return;
      try { tgHandle_(m); } catch (err) { tgReply_(m, '⚠️ Ошибка: ' + err.message); }
    });
  } finally { lock.releaseLock(); }
}

function tgReply_(m, text) {
  tgApi_('sendMessage', {chat_id: m.chat.id, text: text, reply_to_message_id: m.message_id, disable_web_page_preview: true});
}

var TG_TEMPLATE = 'Дата: 20.12\nВремя: 14:00\nДлительность: 120\nУслуга: SPA-отдых\nИмя: Анна\nТелефон: +7 900 123-45-67\nКомментарий: ';

function tgHandle_(m) {
  var text = m.text.trim();
  var cmd = (text.match(/^\/(\w+)/) || [])[1];
  if (cmd) cmd = cmd.toLowerCase();
  if (cmd === 'new' || cmd === 'start' || cmd === 'help') {
    return tgReply_(m, 'Скопируйте шаблон, замените данные и отправьте сюда одним сообщением ' +
      '(обязательно: дата, время, имя; длительность в минутах, по умолчанию ' + DEFAULT_MIN + '):\n\n' + TG_TEMPLATE +
      '\n\n/today — записи на сегодня, /tomorrow — на завтра.');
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
  var who = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') || 'администратор';

  if (overlaps_(bookings_(f.date), f.date, f.start, f.min)) {
    return tgReply_(m, '⛔ ' + tgWhen_(f) + ' уже занято (' + MAX_PER_SLOT + ' записи). Если всё равно нужно — добавьте строку в таблицу вручную.');
  }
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
  tgReply_(m, '✅ Записал: ' + tgWhen_(f) + ', ' + f.name + (f.services ? ', ' + f.services : '') + '.');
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
