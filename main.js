// Отзывы — тексты из макета Figma (блок «06 Отзывы»)
const REVIEWS = [
  ['Отзыв в Instagram','Ольга','Это был лучший массаж в моей жизни! Дамира создаёт невероятно расслабляющую атмосферу. После сеанса я почувствовала лёгкость во всём теле, прилив энергии и отличное настроение. Мастер очень вежливый и тактичный. Обязательно вернусь!'],
  ['Сообщение салону','Мария','Это был не просто поход в SPA, а настоящее удовольствие и забота о себе! Массаж делала Нафизат — очень внимательная и заботливая. В фитобочке подходила, вытирала лоб, дала попить чай через трубочку — из таких мелочей и складывается ощущение заботы. После процедур помыла мне голову и высушила волосы. Нафизат, вы просто лучшая!'],
  ['Отзыв в Instagram','Виктория','Сегодня были в спа на массаже вместе с мамой. Нам всё очень понравилось: уютная атмосфера, внимательный персонал и прекрасный массаж. Вышли отдохнувшими и довольными. Спасибо за чудесный отдых — с удовольствием придём ещё!'],
  ['Сообщение мастеру','Дарья','Дамира, честно отдохнула на полную катушку, спасибо большое твоей команде! Прекрасные, профессиональные мастера, всех встретили очень радушно. Нынче много говорят про одноразовые тапочки — у вас, оказывается, всё есть. Буду всем рекомендовать, успехов в работе!'],
  ['Сообщение мастеру','Наталья','Огромное спасибо, у вас лёгкая рука, массаж очень понравился! Вернулась счастливая и лёгкая, как маленький ребёнок, — теперь буду ходить к вам постоянно. А от салона и его расположения просто нет слов!'],
  ['Отзыв в Instagram','Анна','У вас золотые руки! После вашего массажа такое чувство лёгкости и расслабления — огромное спасибо!'],
  ['Отзыв в Instagram','Екатерина','Спасибо вам большое за невероятное расслабление и лёгкость. Ваше мастерство и внимательность просто поражают. Обязательно вернусь!'],
  ['Сообщение мастеру','Елена','Была на массаже. У Дамиры всё понравилось: уютная обстановка, внимательный мастер и отличный результат. Рекомендую всем!'],
  ['Сообщение мастеру','Юлия','Пришла на массаж, осталась очень довольна. Приятная атмосфера, профессиональный подход и качественный массаж. После сеанса почувствовала лёгкость и расслабление. Дамирочка, спасибо, обязательно приду ещё!'],
  ['Сообщение мастеру','Ксения','Дамира, родная, огромное тебе спасибо! У тебя золотые ручки, массаж был именно таким, как я мечтала! Моё тело довольно, а душа счастлива! Желаю тебе успехов в твоём деле, расти и сияй!'],
  ['Сообщение мастеру','Алина','Дамира, от души благодарю тебя за массаж! Ты не только прекрасный мастер, но и замечательный человек. У тебя действительно золотые руки и доброе сердце. Желаю здоровья, благополучия и успеха во всём!'],
  ['Сообщение мастеру','Татьяна','Добрый день! Я в восторге от мастера Дамиры. Она сделала массаж лучше всех! Мне очень понравилось. Всем советую прийти к ней на массаж.'],
  ['Сообщение мастеру','Светлана','Дамира, большое тебе спасибо! Давно тебя знаю — ты всегда относишься с теплом и бережно, никогда не повысишь голос. Желаю успехов в работе, здоровья и исполнения всех целей!'],
  ['Сообщение мастеру','Ирина','Дамирочка, спасибо тебе за такой классный массаж, я так довольна! Всегда рада попасть к тебе на процедуры — всегда узнаёшь что-нибудь новое и полезное. Желаю дальнейшего развития и здоровья!'],
  ['Сообщение салону','Полина','Были сегодня у вас на процедуре с подругой. Хотим выразить огромную благодарность феечкам Алтынай и Нафизат — у них золотые ручки. Вернёмся ещё!'],
  ['Сообщение подруге','Людмила','Сходила сегодня в спа-салон. Очень приятно провела два часа — здорово! Спасибо, что посоветовали, и спасибо за приятные ощущения.'],
  ['Отзыв в Instagram','Марина','Кайф! Спасибо за расслабление.'],
];

const track = document.getElementById('track');
const esc = s => s.replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
track.innerHTML = REVIEWS.map(([src, name, text]) => `
  <article class="review">
    <div><p class="review__src">${esc(src)}</p><p class="review__text">${esc(text)}</p></div>
    <div><p class="review__quote" aria-hidden="true">”</p>
      <div class="review__author"><span class="review__avatar">${name[0]}</span><span class="review__name">${esc(name)}</span></div></div>
  </article>`).join('');

document.querySelectorAll('.arrow').forEach(b => b.addEventListener('click', () => {
  const card = track.querySelector('.review');
  track.scrollBy({left: (card.offsetWidth + 12) * Number(b.dataset.dir), behavior: 'smooth'});
}));

// Закрывать мобильное меню при переходе по ссылке
document.querySelectorAll('.nav__links a').forEach(a => a.addEventListener('click', () => document.body.classList.remove('menu-open')));

// Прайс-лист: раскрытие строк
document.querySelectorAll('.price__row').forEach(btn => btn.addEventListener('click', () => {
  const item = btn.parentElement;
  const open = !item.classList.contains('is-open');
  item.classList.toggle('is-open', open);
  btn.setAttribute('aria-expanded', open);
}));

// Маска телефона
function maskPhone(input){
  input.addEventListener('input', () => {
    let d = input.value.replace(/\D/g, '');
    if (!d) { input.value = ''; return; }
    if (d.startsWith('8')) d = '7' + d.slice(1);
    if (!d.startsWith('7')) d = '7' + d;
    d = d.slice(0, 11);
    const p = [d.slice(1,4), d.slice(4,7), d.slice(7,9), d.slice(9,11)];
    let v = '+7';
    if (p[0]) v += ' (' + p[0];
    if (p[0].length === 3) v += ')';
    if (p[1]) v += ' ' + p[1];
    if (p[2]) v += '-' + p[2];
    if (p[3]) v += '-' + p[3];
    input.value = v;
  });
}
document.querySelectorAll('input[type=tel]').forEach(maskPhone);

const WA = 'https://wa.me/79800996391?text=';

/* ================= GOOGLE ТАБЛИЦА =================
   Адрес веб-приложения Apps Script (google-sheets/Code.gs). Пока пусто — заявки уходят только в WhatsApp. */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbz6qnzFOq7MgQuYlNWuwiOSaq17yvrzOSj0Hh3rMdINOgHkH_sFO2WF5Mo8abwRv1ym/exec';

// Отправить заявку в таблицу. Ответ: {ok:true} | {ok:false, error:'busy'} | null (нет связи / не настроено)
async function saveToSheet(data){
  if (!SHEET_URL) return null;
  try {
    const r = await fetch(SHEET_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify(data)});
    return await r.json();
  } catch (err) { return null; }
}
// Открыть WhatsApp так, чтобы браузер не заблокировал окно, пока ждём ответа таблицы
function openWa(){
  const w = window.open('', '_blank');
  if (w) try { w.document.write('<p style="font:16px sans-serif;padding:24px">Открываем WhatsApp…</p>'); } catch (e) {}
  return {go: msg => { const url = WA + encodeURIComponent(msg); w ? (w.location.href = url) : (location.href = url); }, close: () => w && w.close()};
}

// Заявка из блока «Запись»: открывает WhatsApp салона с заполненным сообщением
document.getElementById('form').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const msg = `Здравствуйте! Хочу записаться.\nИмя: ${f.name.value}\nТелефон: ${f.phone.value}\nУслуга: ${f.program.value}`;
  const wa = openWa();
  saveToSheet({source:'Сайт: перезвонить', website:f.website.value, name:f.name.value, phone:f.phone.value, services:f.program.value}).then(() => wa.go(msg));
});

/* ================= ОНЛАЙН-ЗАПИСЬ (попап) ================= */
const SERVICES = {
  'SPA-программы': [
    {name:'Полное расслабление', min:125, price:5000, note:'125 мин · Классический массаж, массаж лица, SPA-массаж кожи головы и фитобочка'},
    {name:'SPA-отдых', min:120, price:3500, note:'2 часа · Массаж тела, массаж лица и SPA для головы'},
    {name:'Полное обновление', min:120, price:null, note:'2 часа · Массаж тела, уход за лицом и волосами'},
  ],
  'Массаж': [
    {group:'МАССАЖ ТЕЛА'},
    {name:'Лимфодренажный', min:55, price:2500},
    {name:'Антицеллюлитный', min:50, price:3000},
    {name:'Для беременных', min:55, price:2000},
    {name:'Массаж спины', min:35, price:1000},
    {name:'Массаж шеи', min:35, price:1200},
    {name:'SPA-массаж головы', min:35, price:999},
    {group:'МАССАЖ ЛИЦА'},
    {name:'Скульптурный', min:55, price:2500},
    {name:'Буккальный', min:40, price:1800},
  ],
  'Абонемент': [
    {name:'SPA-абонемент', min:null, price:25000, note:'10 дней · Стоунтерапия, баночный и медовый массаж, восстановление'},
  ],
};
const ALL = Object.values(SERVICES).flat().filter(s => s.name);
// Салон работает с 10:00 до 22:00; последнее начало — 21:00.
const half = (a, b) => { const r = []; for (let m = a * 60; m <= b * 60; m += 30) r.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + (m % 60 ? '30' : '00')); return r; };
const SLOTS = {'Утро': half(10, 11.5), 'День': half(12, 16.5), 'Вечер': half(17, 21)};
const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_G = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const DAYS = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];
const rub = n => n.toLocaleString('ru-RU').replace(/\u00a0/g, ' ') + ' ₽';

const bk = document.getElementById('bk');
const today = new Date(); today.setHours(0,0,0,0);
const st = {step:1, view:new Date(today.getFullYear(), today.getMonth(), 1), date:null, time:null, tab:'SPA-программы', picked:new Set()};

// Занятое время из таблицы: {cap, list:[{date:'2026-12-17', start:600, min:120}]}
const busy = {cap:4, list:[], loading:false};
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const toMin = t => { const [h,m] = t.split(':').map(Number); return h * 60 + m; };
async function loadBusy(){
  if (!SHEET_URL) return;
  busy.loading = true; if (st.step === 1) renderSlots();
  try {
    const r = await (await fetch(SHEET_URL)).json();
    if (r && r.ok) { busy.cap = r.cap || 1; busy.list = r.busy.map(b => ({date:b.date, start:toMin(b.start), min:b.min})); }
  } catch (err) {}
  busy.loading = false;
  if (st.step === 1) { if (st.date && st.time && isBusy(st.date, st.time, 1)) st.time = null; renderSlots(); }
}
// Занято ли время t в день d, если визит длится min минут
function isBusy(d, t, min){
  const key = ymd(d), s = toMin(t);
  return busy.list.filter(b => b.date === key && s < b.start + b.min && b.start < s + min).length >= busy.cap;
}

function openBk(service){
  if (service) { st.picked = new Set([service]); st.tab = Object.keys(SERVICES).find(k => SERVICES[k].some(s => s.name === service)) || st.tab; }
  bk.hidden = false; document.body.classList.add('bk-open');
  go(1); loadBusy();
}
function closeBk(){ bk.hidden = true; document.body.classList.remove('bk-open'); }
document.querySelectorAll('[data-book]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); openBk(el.dataset.book || null); }));
bk.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', closeBk));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !bk.hidden) closeBk(); });

function go(n){
  st.step = n;
  bk.querySelectorAll('.bk__step').forEach(s => s.hidden = Number(s.dataset.step) !== n);
  bk.querySelectorAll('.bk__steps i').forEach((b,i) => b.classList.toggle('on', i < Math.min(n,3)));
  document.getElementById('bkBack').style.visibility = (n === 1 || n === 4) ? 'hidden' : 'visible';
  if (n === 1) renderCal();
  if (n === 2) renderSvc();
  if (n === 3) renderVisit();
  bk.querySelector('.bk__box').scrollTop = 0;
}
document.getElementById('bkBack').addEventListener('click', () => go(Math.max(1, st.step - 1)));

// шаг 1 — календарь и время
function renderCal(){
  const y = st.view.getFullYear(), m = st.view.getMonth();
  document.getElementById('calMonth').textContent = `${MONTHS[m]} ${y}`;
  document.getElementById('calPrev').disabled = y === today.getFullYear() && m === today.getMonth();
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const start = new Date(y, m, 1 - first);
  let html = '';
  for (let i = 0; i < 42; i++){
    const d = new Date(start); d.setDate(start.getDate() + i);
    if (i >= 35 && d.getMonth() !== m) break;
    const other = d.getMonth() !== m, past = d < today;
    const cls = ['cal__d', other && 'is-other', past && 'is-past', +d === +today && 'is-today', st.date && +d === +st.date && 'is-sel'].filter(Boolean).join(' ');
    html += `<button type="button" class="${cls}" data-d="${+d}" ${past || other ? 'disabled' : ''}>${d.getDate()}</button>`;
  }
  const grid = document.getElementById('calGrid');
  grid.innerHTML = html;
  grid.querySelectorAll('.cal__d:not([disabled])').forEach(b => b.addEventListener('click', () => { st.date = new Date(Number(b.dataset.d)); st.time = null; renderCal(); }));
  renderSlots();
}
document.getElementById('calPrev').addEventListener('click', () => { st.view.setMonth(st.view.getMonth() - 1); renderCal(); });
document.getElementById('calNext').addEventListener('click', () => { st.view.setMonth(st.view.getMonth() + 1); renderCal(); });
function renderSlots(){
  const box = document.getElementById('slots');
  if (!st.date) { box.innerHTML = '<p class="slots__hint">Выберите дату, чтобы увидеть время</p>'; }
  else {
    const now = new Date();
    box.innerHTML = (st.warn ? '<p class="slots__hint slots__hint--warn">Это время уже занято. Выберите, пожалуйста, другое.</p>' : '') + (busy.loading ? '<p class="slots__hint">Проверяем свободное время…</p>' : '') + Object.entries(SLOTS).map(([part, times]) => `
      <div class="slots__group"><p class="slots__label">${part.toUpperCase()}</p><div class="slots__row">${
        times.map(t => { const [h,mi] = t.split(':'); const dt = new Date(st.date); dt.setHours(h, mi);
          const taken = isBusy(st.date, t, 1);
          return `<button type="button" class="slot${st.time === t ? ' is-sel' : ''}${taken ? ' is-busy' : ''}" data-t="${t}" ${dt < now || taken ? 'disabled' : ''} ${taken ? 'title="Время занято"' : ''}>${t}</button>`; }).join('')
      }</div></div>`).join('');
    box.querySelectorAll('.slot:not([disabled])').forEach(b => b.addEventListener('click', () => { st.time = b.dataset.t; st.warn = false; renderSlots(); }));
  }
  document.getElementById('toStep2').disabled = !(st.date && st.time);
}
document.getElementById('toStep2').addEventListener('click', () => go(2));

// шаг 2 — услуги
function renderSvc(){
  document.getElementById('tabs').innerHTML = Object.keys(SERVICES).map(k => `<button type="button" class="tab${k === st.tab ? ' is-on' : ''}" data-tab="${k}">${k}</button>`).join('');
  document.querySelectorAll('#tabs .tab').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; renderSvc(); }));
  const list = document.getElementById('svcList');
  list.innerHTML = SERVICES[st.tab].map(s => s.group ? `<p class="svc__group">${s.group}</p>` : `
    <button type="button" class="svc__item${s.note ? '' : ' svc__item--row'}${st.picked.has(s.name) ? ' is-on' : ''}" data-name="${s.name}">
      <span class="svc__check"></span>
      ${s.note ? `<span class="svc__info"><b>${s.name}</b><small>${s.note}</small><em>${s.price ? rub(s.price) : 'по прайсу'}</em></span>`
               : `<span class="svc__name">${s.name}</span><small>${s.min} мин</small><em>${rub(s.price)}</em>`}
    </button>`).join('');
  list.querySelectorAll('.svc__item').forEach(b => b.addEventListener('click', () => {
    const n = b.dataset.name; st.picked.has(n) ? st.picked.delete(n) : st.picked.add(n); renderSvc();
  }));
  const sum = summary();
  document.getElementById('sumInfo').textContent = sum.count ? `${sum.count} ${plural(sum.count,'услуга','услуги','услуг')}${sum.min ? ' · ' + sum.min + ' мин' : ''}` : 'Ничего не выбрано';
  document.getElementById('sumPrice').textContent = sum.count ? sum.priceText : '';
  document.getElementById('toStep3').disabled = !sum.count;
}
function plural(n,a,b,c){ const m10=n%10, m100=n%100; return m10===1&&m100!==11?a:(m10>=2&&m10<=4&&(m100<10||m100>=20)?b:c); }
function summary(){
  const items = ALL.filter(s => st.picked.has(s.name));
  const total = items.reduce((a,s) => a + (s.price || 0), 0);
  const unknown = items.some(s => !s.price);
  const min = items.every(s => s.min) ? items.reduce((a,s) => a + s.min, 0) : 0;
  return {items, count:items.length, min, priceText: (total ? rub(total) : '') + (unknown ? (total ? ' + ' : '') + 'по прайсу' : '')};
}
document.getElementById('toStep3').addEventListener('click', () => go(3));

// шаг 3 — данные
function timeRange(){
  const sum = summary();
  if (!sum.min) return st.time;
  const [h,m] = st.time.split(':').map(Number); const end = new Date(2000,0,1,h,m + sum.min);
  return `${st.time} — ${String(end.getHours()).padStart(2,'0')}:${String(end.getMinutes()).padStart(2,'0')}`;
}
function dateText(){ return `${DAYS[st.date.getDay()]}, ${st.date.getDate()} ${MONTHS_G[st.date.getMonth()]}`; }
function renderVisit(){
  const sum = summary();
  document.getElementById('vDate').textContent = dateText();
  document.getElementById('vTime').textContent = timeRange();
  document.getElementById('vList').innerHTML = sum.items.map(s => `<li><span>${s.name}</span><em>${s.price ? rub(s.price) : 'по прайсу'}</em></li>`).join('');
  document.getElementById('totalPrice').textContent = sum.priceText;
}
document.getElementById('vEdit').addEventListener('click', () => go(1));
document.getElementById('bkForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, sum = summary(), btn = f.querySelector('[type=submit]');
  if (btn.disabled) return;
  // время могло оказаться занятым с учётом длительности выбранных услуг
  if (isBusy(st.date, st.time, sum.min || 60)) return busyBack();
  const msg = [
    'Здравствуйте! Хочу записаться онлайн.',
    `Дата: ${dateText()}, ${timeRange()}`,
    `Услуги: ${sum.items.map(s => s.name).join(', ')}`,
    `Итого: ${sum.priceText}`,
    `Имя: ${f.name.value}`,
    `Телефон: ${f.phone.value}`,
    f.comment.value ? `Комментарий: ${f.comment.value}` : '',
    `Напоминание: ${f.remind.value}`,
  ].filter(Boolean).join('\n');
  const wa = openWa();
  btn.disabled = true; btn.textContent = 'ОТПРАВЛЯЕМ…';
  const res = await saveToSheet({
    source:'Сайт: онлайн-запись', website:f.website.value, date:ymd(st.date), time:st.time, min:sum.min || '',
    services:sum.items.map(s => s.name).join(', '), total:sum.priceText,
    name:f.name.value, phone:f.phone.value, comment:f.comment.value, remind:f.remind.value,
  });
  btn.disabled = false; btn.textContent = 'ЗАПИСАТЬСЯ';
  if (res && res.ok === false && res.error === 'busy') { wa.close(); return busyBack(); }
  wa.go(msg);
  go(4);
});
// Время заняли: вернуть на выбор даты и показать актуальные слоты
function busyBack(){
  st.time = null; st.warn = true; go(1); loadBusy();
}
