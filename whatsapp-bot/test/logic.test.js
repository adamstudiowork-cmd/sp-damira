import test from 'node:test';
import assert from 'node:assert/strict';
import { due, kindsFor, normPhone, visitTime, messageFor, inQuietHours } from '../logic.js';

const at = (s) => new Date(s + '+03:00').getTime();
const item = (o) => ({ row: 2, date: '2026-12-20', time: '14:00', name: 'Анна Иванова', phone: '+7 900 123-45-67',
  remind: '', status: 'Новая', created: '10.12.2026 12:00', wa: '', services: 'SPA-отдых', ...o });

test('номера', () => {
  assert.equal(normPhone('8 (900) 123-45-67'), '79001234567');
  assert.equal(normPhone('9001234567'), '79001234567');
  assert.equal(normPhone('123'), '');
});

test('выбор клиента', () => {
  assert.deepEqual(kindsFor('Не нужно'), []);
  assert.deepEqual(kindsFor('За сутки до визита'), ['day']);
  assert.deepEqual(kindsFor('За 3 часа до визита'), ['h3']);
  assert.deepEqual(kindsFor(''), ['day', 'h2']);
});

test('за сутки и за 2 часа', () => {
  const it = item();
  assert.equal(due([it], {}, at('2026-12-19T13:59:00')).length, 0);
  assert.deepEqual(due([it], {}, at('2026-12-19T14:01:00')).map((d) => d.kind), ['day']);
  assert.deepEqual(due([it], {}, at('2026-12-20T12:05:00')).map((d) => d.kind), ['h2']);
  assert.equal(due([it], { '2026-12-20|14:00|79001234567': { h2: 1 } }, at('2026-12-20T12:05:00')).length, 0);
  assert.equal(due([item({ wa: 'сутки ✓ 19.12 14:01' })], {}, at('2026-12-19T15:00:00')).length, 0);
});

test('отменённые, свежие записи, тихие часы', () => {
  assert.equal(due([item({ status: 'Отменена' })], {}, at('2026-12-19T15:00:00')).length, 0);
  assert.equal(due([item({ created: '19.12.2026 13:00' })], {}, at('2026-12-19T15:00:00')).length, 0);
  const early = item({ time: '10:00' });
  assert.equal(due([early], {}, at('2026-12-20T08:00:00')).length, 0); // 8 утра — рано
  assert.deepEqual(due([early], {}, at('2026-12-20T09:00:00')).map((d) => d.kind), ['h2']);
  assert.ok(inQuietHours(at('2026-12-20T22:00:00')));
});

test('текст', () => {
  const t = messageFor('day', item(), { name: 'SP Damira', address: 'ТЦ Аструм', phone: '+7' });
  assert.match(t, /Анна!/);
  assert.match(t, /20 декабря, в 14:00/);
  assert.equal(visitTime('2026-12-20', '14:00'), Date.UTC(2026, 11, 20, 11, 0));
});
