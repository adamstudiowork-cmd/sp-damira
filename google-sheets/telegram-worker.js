// Cloudflare Worker — посредник для мгновенных ответов Telegram-бота.
// Telegram → этот Worker (сразу отвечает «ok») → веб-приложение Apps Script (обрабатывает запись).
// Переменные Worker (Settings → Variables): SCRIPT_URL — адрес /exec веб-приложения,
// SECRET (тип Secret) — тот же, что TG_HOOK_SECRET в Code.gs. Токен бота здесь не нужен.
export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('SP Damira bot OK');
    if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.SECRET) {
      return new Response('forbidden', {status: 403});
    }
    const update = await request.json();
    ctx.waitUntil(fetch(env.SCRIPT_URL, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({tg_secret: env.SECRET, tg_update: update}),
      redirect: 'follow',
    }));
    return new Response('ok');
  },
};
