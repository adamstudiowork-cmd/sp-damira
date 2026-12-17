// Чистая логика напоминаний: без сети, чтобы её можно было проверить тестами.

const MSK = '+03:00'; // Москва, без перехода на летнее время
const H = 3600e3, M = 60e3;

// Виды напоминаний: за сколько до визита, до какого момента ещё имеет смысл слать,
// и не слать, если запись создана меньше чем за freshBefore до визита (клиент только что записался).
export const KINDS = {
  day: { label: 'сутки', before: 24 * H, until: 6 * H, freshBefore: 26 * H },
  h3:  { label: '3ч',    before: 3 * H,  until: 1 * H, freshBefore: 4 * H },
  h2:  { label: '2ч',    before: 2 * H,  until: 40 * M, freshBefore: 3 * H },
};

const SKIP_STATUSES = ['отменена', 'отмена', 'отменено', 'занято'];

// Что выбрал клиент на сайте в поле «Напоминание»
export function kindsFor(remind) {
  const r = String(remind || '').toLowerCase();
  if (r.includes('не нужно')) return [];
  if (r.includes('сутки')) return ['day'];
  if (r.includes('3 час')) return ['h3'];
  return ['day', 'h2']; // запись из Telegram или вручную — оба напоминания
}

export function visitTime(date, time) {
  return new Date(`${date}T${time}:00${MSK}`).getTime();
}

// «17.12.2026 14:05» → мс
export function parseCreated(s) {
  const m = String(s || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const p = (x) => String(x).padStart(2, '0');
  return new Date(`${m[3]}-${p(m[2])}-${p(m[1])}T${p(m[4])}:${m[5]}:00${MSK}`).getTime();
}

// Российские номера: 8 9xx… → 7 9xx…, 9xx… (10 цифр) → 7 9xx…
export function normPhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  if (d.length === 10 && d[0] === '9') d = '7' + d;
  return d.length >= 10 && d.length <= 15 ? d : '';
}

export function mskMinutes(ts) {
  const d = new Date(ts + 3 * H);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function inQuietHours(ts, from = '09:00', to = '21:30') {
  const m = mskMinutes(ts);
  return m < toMin(from) || m > toMin(to);
}

export const keyOf = (it) => `${it.date}|${it.time}|${normPhone(it.phone)}`;

// Какие напоминания нужно отправить сейчас: [{item, kind}]
export function due(items, sent, now, opts = {}) {
  if (inQuietHours(now, opts.quietFrom, opts.quietTo)) return [];
  const out = [];
  for (const it of items) {
    if (SKIP_STATUSES.includes(String(it.status || '').trim().toLowerCase())) continue;
    if (!normPhone(it.phone) || !it.date || !it.time) continue;
    const t = visitTime(it.date, it.time);
    const created = parseCreated(it.created);
    const done = sent[keyOf(it)] || {};
    for (const k of kindsFor(it.remind)) {
      const kd = KINDS[k];
      if (done[k]) continue;
      if (String(it.wa || '').includes(kd.label + ' ✓')) continue; // уже отмечено в таблице
      if (now < t - kd.before || now > t - kd.until) continue;
      if (created && created > t - kd.freshBefore) continue;
      out.push({ item: it, kind: k });
    }
  }
  return out;
}

// Подтверждение новой записи: сразу после бронирования (без «тихих часов» — клиент только что записался сам).
// Только для записей, созданных не раньше CONFIRM_WINDOW назад, чтобы при запуске не писать по старым.
export const CONFIRM = { label: 'подтверждение', window: 3 * H };

export function confirmDue(items, sent, now) {
  const out = [];
  for (const it of items) {
    if (SKIP_STATUSES.includes(String(it.status || '').trim().toLowerCase())) continue;
    if (!normPhone(it.phone) || !it.date || !it.time) continue;
    const created = parseCreated(it.created);
    if (!created || created < now - CONFIRM.window || created > now + 10 * M) continue;
    if (visitTime(it.date, it.time) < now) continue;
    if ((sent[keyOf(it)] || {}).confirm) continue;
    if (String(it.wa || '').includes(CONFIRM.label + ' ✓') || String(it.wa || '').includes('нет WhatsApp')) continue;
    out.push({ item: it, kind: 'confirm' });
  }
  return out;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export function humanDate(date) {
  const [, mo, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[mo - 1]}`;
}

function firstName(name) {
  const n = String(name || '').trim().split(/\s+/)[0] || '';
  return n.length > 1 && n.length < 30 ? n : '';
}

export function messageFor(kind, it, salon) {
  const name = firstName(it.name);
  const hello = name ? `Здравствуйте, ${name}!` : 'Здравствуйте!';
  const svc = it.services ? `\nУслуга: ${it.services.replace(/\s*\([^)]*₽[^)]*\)/g, '').slice(0, 200)}` : '';
  const addr = `\nАдрес: ${salon.address}`;
  if (kind === 'confirm') {
    return `${hello} Ваша запись в ${salon.name} подтверждена ✅\n\n` +
      `Дата: ${humanDate(it.date)}, ${it.time}${svc}${addr}\n\n` +
      `Накануне и в день визита мы напомним о записи. Если планы изменятся, просто ответьте на это сообщение или позвоните ${salon.phone}. Ждём вас!`;
  }
  if (kind === 'day') {
    return `${hello} Напоминаем о вашей записи в ${salon.name} завтра, ${humanDate(it.date)}, в ${it.time}.${svc}${addr}\n\n` +
      `Если планы изменились, пожалуйста, ответьте на это сообщение или позвоните ${salon.phone}. Ждём вас!`;
  }
  const when = kind === 'h3' ? 'через 3 часа' : 'через 2 часа';
  return `${hello} Ждём вас сегодня в ${it.time} (${when}) в ${salon.name}.${addr}\n\n` +
    `Если опаздываете или не получается прийти, напишите нам, пожалуйста. До встречи!`;
}

// Убрать из памяти отправок записи старше 3 дней
export function pruneSent(sent, now) {
  for (const k of Object.keys(sent)) {
    const [date, time] = k.split('|');
    if (visitTime(date, time) < now - 3 * 24 * H) delete sent[k];
  }
  return sent;
}
