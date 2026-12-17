/* Анимации сайта SP Damira (в духе siyaiyou.com).
   Запись (main.js) не трогает: только ставит атрибуты, классы и CSS-переменные. */
(function () {
  var root = document.documentElement;
  if (!root.classList.contains('anim')) return; // «уменьшить движение» или старый браузер
  window.__spAnim = true;

  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function mark(list, type, step, base) {
    list.forEach(function (el, i) {
      if (type === 'reveal') el.setAttribute('data-reveal', '');
      else el.setAttribute('data-a', type || '');
      el.style.setProperty('--d', ((base || 0) + i * (step || 0)).toFixed(2) + 's');
    });
    return list;
  }

  /* ---------- HERO: проигрывается сразу при загрузке ---------- */
  var hero = [];
  function heroEl(sel, type, d) {
    var el = document.querySelector(sel);
    if (el) { mark([el], type, 0, d); hero.push(el); }
  }
  heroEl('.hero__photo', 'reveal', 0);
  heroEl('.hero__panel', 'reveal', 0.1);
  heroEl('.nav', 'down', 0.55);
  heroEl('.brand', 'fade', 0.9);
  var title = document.querySelector('.hero__title');
  if (title && title.firstChild && title.firstChild.nodeType === 3) {
    // первая строка заголовка — в отдельный блок, чтобы строки выезжали по очереди
    var line = document.createElement('span');
    line.textContent = title.firstChild.textContent;
    line.style.display = 'block';
    line.style.color = 'inherit';
    title.replaceChild(line, title.firstChild);
  }
  $$('.hero__title > span').forEach(function (s, i) { mark([s], '', 0, 0.55 + i * 0.12); hero.push(s); });
  $$('.hero__pills > *').forEach(function (s, i) { mark([s], '', 0, 0.85 + i * 0.08); hero.push(s); });
  heroEl('.hero__sub', 'fade', 1.05);
  heroEl('.hero__price', 'fade', 1.15);
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { hero.forEach(function (el) { el.classList.add('is-in'); }); });
  });

  /* ---------- секции: появление при скролле ---------- */
  $$('.section-head').forEach(function (h) { mark($$(':scope > *', h), '', 0.1); });
  $$('.program').forEach(function (p, i) {
    var d = (i % 2) * 0.12; // соседние карточки в ряду — с небольшим сдвигом
    mark([p], '', 0, d);
    mark($$('.program__img', p), 'reveal', 0, d + 0.1);
  });
  $$('.price__panel').forEach(function (p) {
    mark([p], '', 0);
    mark($$('.price__group, .price__item', p), '', 0.05, 0.15);
  });
  mark($$('.atmo__content > *'), '', 0.15, 0.1);
  mark($$('.amen__bar li'), '', 0.08);
  $$('.feature').forEach(function (f, i) {
    f.style.setProperty('--i', i);
    mark($$('.feature__img', f), 'reveal', 0, 0);
    mark($$('.feature__body > *', f), '', 0.08, 0.2);
  });
  mark($$('.reviews__head > *'), '', 0.1);
  mark($$('.review'), '', 0.08);
  mark($$('.booking__img'), 'reveal', 0);
  mark($$('.booking__body > *'), '', 0.07, 0.15);
  mark($$('.form > *:not(.hp)'), '', 0.06, 0.3);
  mark($$('.footer__card'), '', 0);

  function finishReveal(el, ms) {
    if (el.hasAttribute('data-reveal')) setTimeout(function () { el.classList.add('is-done'); }, ms);
  }
  hero.forEach(function (el) { finishReveal(el, 2400); });

  var targets = $$('[data-a], [data-reveal]').filter(function (el) { return hero.indexOf(el) < 0; });
  function show(el) { el.classList.add('is-in'); finishReveal(el, 2200); }
  // фото, скрытое clip-path, браузер считает «невидимым», поэтому следим за его родителем
  var watch = new Map();
  targets.forEach(function (el) {
    var node = el.hasAttribute('data-reveal') ? el.parentElement : el;
    if (!watch.has(node)) watch.set(node, []);
    watch.get(node).push(el);
  });
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      (watch.get(e.target) || []).forEach(show);
      io.unobserve(e.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  watch.forEach(function (_, node) { io.observe(node); });

  // переход по якорю (#booking и т.п.): всё, что выше экрана, показываем сразу
  function showPassed() {
    targets.forEach(function (el) {
      if (!el.classList.contains('is-in') && el.getBoundingClientRect().bottom < 0) { show(el); io.unobserve(el); }
    });
  }

  /* ---------- скролл: параллакс интерьера и «стопка» карточек ---------- */
  var atmoImg = document.querySelector('.atmo__inner > img');
  var atmo = atmoImg && atmoImg.parentNode;
  var feats = $$('.feature');
  var desk = window.matchMedia('(min-width:1025px)');
  var ticking = false;
  function onScroll() {
    ticking = false;
    var vh = window.innerHeight;
    if (atmo) {
      var r = atmo.getBoundingClientRect();
      if (r.bottom > 0 && r.top < vh) {
        var p = (r.top + r.height / 2 - vh / 2) / (vh / 2 + r.height / 2); // от -1 до 1
        atmoImg.style.setProperty('--py', (p * -50).toFixed(1) + 'px');
      }
    }
    for (var i = 0; i < feats.length - 1; i++) {
      if (!desk.matches) { feats[i].style.removeProperty('--s'); continue; }
      var a = feats[i].getBoundingClientRect(), b = feats[i + 1].getBoundingClientRect();
      var k = Math.min(1, Math.max(0, 1 - (b.top - a.top) / a.height)); // насколько следующая карточка накрыла
      feats[i].style.setProperty('--s', (1 - k * 0.05).toFixed(4));
    }
    showPassed();
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();
})();
