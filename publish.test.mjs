import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { change, compare, validate } from './publish.mjs';

const status = JSON.parse(readFileSync(new URL('./status.json', import.meta.url), 'utf8'));
const now = new Date(Date.parse(status.updatedAt) + 3600_000);

test('the published file is valid', () => { validate(status); });

test('an update changes one platform and always gets a later date', () => {
  const next = change(status, 'update', 'mobile', { latest: '1.2.0', minimum: '1.0.0', message: 'سلام' }, now);
  assert.equal(next.platforms.mobile.latest, '1.2.0');
  assert.deepEqual(next.platforms.extension, status.platforms.extension);
  const again = change(next, 'update', 'mobile', { message: 'دوم' }, new Date(0));
  assert.ok(Date.parse(again.updatedAt) > Date.parse(next.updatedAt));
  assert.equal(again.platforms.mobile.latest, '1.2.0');
});

test('a notice has an end and can be cleared', () => {
  const next = change(status, 'notice', 'سرور قطع است', { hours: '2' }, now);
  assert.equal(Date.parse(next.notice.until) - now, 2 * 3600_000);
  assert.equal(change(next, 'notice', undefined, { clear: true }, now).notice, null);
});

test('mistakes that would lock or mislead users are refused', () => {
  const update = (o) => () => change(status, 'update', 'extension', o, now);
  assert.throws(update({ latest: '4.0.1', minimum: '9.0.0' }), /قفل/);
  assert.throws(update({ latest: 'four' }), /نسخه/);
  assert.throws(update({ url: 'https://dictameet.ir.evil.com' }), /لینک/);
  assert.throws(update({}), /تغییر/);
  assert.throws(() => change(status, 'update', 'toaster', { latest: '1.0' }, now), /پلتفرم/);
  assert.throws(() => change(status, 'notice', '', {}, now), /خالی/);
});

test('versions compare by number', () => {
  assert.equal(compare('4.10.0', '4.9.9'), 1);
  assert.equal(compare('4.0', '4.0.0'), 0);
});
