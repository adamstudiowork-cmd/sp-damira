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
  var name = String(d.name || '').slice(0, 100).trim(), phone = String(d.phone || '').slice(0, 40).trim();
  if (!name || !phone) return json_({ok: false, error: 'no_contacts'});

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
    row[COL.services] = String(d.services || '').slice(0, 500);
    row[COL.total] = String(d.total || '').slice(0, 60);
    row[COL.name] = name;
    row[COL.phone] = "'" + phone; // апостроф — чтобы «+7…» не превратился в формулу
    row[COL.comment] = String(d.comment || '').slice(0, 500);
    row[COL.remind] = String(d.remind || '').slice(0, 60);
    row[COL.status] = 'Новая';
    row[COL.source] = String(d.source || 'Сайт').slice(0, 60);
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
