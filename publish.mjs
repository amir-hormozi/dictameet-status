#!/usr/bin/env node
/** Writes status.json. Without --publish it only shows the result. See README.md. */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = dirname(fileURLToPath(import.meta.url));
const FILE = join(ROOT, 'status.json');
const REPO = 'amir-hormozi/dictameet-status';
const URLS = [
  'https://amir-hormozi.github.io/dictameet-status/status.json',
  `https://raw.githubusercontent.com/${REPO}/main/status.json`,
  `https://cdn.jsdelivr.net/gh/${REPO}@main/status.json`
];
const STORE_ID = 'caeihkpopcndnlkbmkhdlpldkpcefaoh';
export const PLATFORMS = ['extension', 'mobile', 'desktop-dictameet', 'desktop-dictaclass'];
// The clients drop a link to any other host.
export const LINK_HOSTS = [
  'dictameet.ir', 'chromewebstore.google.com', 'microsoftedge.microsoft.com', 'addons.opera.com',
  'addons.mozilla.org', 'apps.apple.com', 'play.google.com', 'cafebazaar.ir', 'myket.ir'
];
const VERSION = /^\d+(\.\d+){1,3}$/;

export function compare(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

const fail = (message) => { throw new Error(message); };

export function validate(status) {
  if (status.v !== 1) fail('v باید ۱ باشد.');
  if (!Number.isFinite(Date.parse(status.updatedAt))) fail('updatedAt تاریخ درستی نیست.');
  for (const [name, p] of Object.entries(status.platforms)) {
    if (!PLATFORMS.includes(name)) fail(`پلتفرم ناشناخته: ${name} (مجاز: ${PLATFORMS.join('، ')})`);
    for (const key of ['latest', 'minimum']) if (!VERSION.test(p[key])) fail(`${name}: ${key} شماره‌ی نسخه نیست.`);
    if (compare(p.minimum, p.latest) > 0) fail(`${name}: minimum از latest بالاتر است؛ کاربر قفل می‌شود و نسخه‌ای برای نصب ندارد.`);
    checkText(p.message, `${name}: message`);
    checkUrl(p.url);
  }
  if (status.notice) {
    if (!status.notice.text) fail('متن اطلاعیه خالی است.');
    checkText(status.notice.text, 'notice');
    checkUrl(status.notice.url);
    if (!Number.isFinite(Date.parse(status.notice.until))) fail('اطلاعیه تاریخ پایان می‌خواهد.');
  }
  return status;
}
function checkText(text = '', name) {
  if (typeof text !== 'string' || text.length > 400) fail(`${name} باید متن و حداکثر ۴۰۰ نویسه باشد.`);
}
function checkUrl(url) {
  if (!url) return;
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !LINK_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h))) {
    fail(`لینک ${url} در اپ‌ها باز نمی‌شود. مجاز: ${LINK_HOSTS.join('، ')}`);
  }
}

/** Applies one command and returns a new, checked status. */
export function change(status, command, target, options, now = new Date()) {
  const next = structuredClone(status);
  if (command === 'update') {
    if (!PLATFORMS.includes(target)) fail(`پلتفرم را بنویسید: ${PLATFORMS.join('، ')}`);
    const given = Object.fromEntries(
      ['latest', 'minimum', 'message', 'url'].filter((k) => options[k] !== undefined).map((k) => [k, options[k]])
    );
    if (!Object.keys(given).length) fail('هیچ تغییری داده نشده است.');
    next.platforms[target] = { ...next.platforms[target], ...given };
  } else if (command === 'notice') {
    if (options.clear) next.notice = null;
    else {
      const hours = Number(options.hours ?? 48);
      if (!(hours > 0 && hours <= 24 * 30)) fail('--hours باید بین ۱ و ۷۲۰ باشد.');
      next.notice = {
        text: (target || '').trim(),
        url: options.url || '',
        until: new Date(now.getTime() + hours * 3600_000).toISOString()
      };
    }
  } else fail('فرمان‌ها: update، notice، check');
  // Always later than before, or the clients keep the old copy.
  next.updatedAt = new Date(Math.max(now.getTime(), Date.parse(status.updatedAt) + 1000)).toISOString();
  return validate(next);
}

async function storeVersion() {
  const query = new URLSearchParams({
    response: 'updatecheck', prodversion: '140.0', acceptformat: 'crx3', x: `id=${STORE_ID}&v=1.0&uc`
  });
  const res = await fetch('https://clients2.google.com/service/update2/crx?' + query, { signal: AbortSignal.timeout(15000) });
  return /<updatecheck[^>]* version="([\d.]+)"/.exec(await res.text())?.[1] || null;
}

async function check(expected) {
  let fresh = 0;
  for (const url of URLS) {
    const got = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
      .then(async (r) => (r.ok ? (await r.json()).updatedAt : `HTTP ${r.status}`))
      .catch((e) => e.message);
    if (got === expected) fresh++;
    console.log(`${got === expected ? '✓ تازه' : '… هنوز نه'}  ${url}  (${got})`);
  }
  return fresh;
}

async function main() {
  const { positionals: [command, target], values } = parseArgs({
    allowPositionals: true,
    options: {
      latest: { type: 'string' }, minimum: { type: 'string' }, message: { type: 'string' }, url: { type: 'string' },
      hours: { type: 'string' }, clear: { type: 'boolean' }, publish: { type: 'boolean' }, force: { type: 'boolean' }
    }
  });
  const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { stdio: 'inherit' });
  if (values.publish) git('pull', '--ff-only', '--quiet');
  const status = JSON.parse(readFileSync(FILE, 'utf8'));
  if (command === 'check') {
    validate(status);
    process.exitCode = (await check(status.updatedAt)) ? 0 : 1;
    return;
  }

  const next = change(status, command, target, values);
  if (command === 'update' && target === 'extension' && !values.force) {
    const inStore = await storeVersion().catch(() => null);
    if (!inStore) fail('نسخه‌ی فروشگاه خوانده نشد. اگر مطمئنید منتشر شده، --force بگذارید.');
    if (compare(next.platforms.extension.latest, inStore) > 0) {
      fail(`فروشگاه کروم هنوز ${inStore} را می‌دهد؛ اول نسخه‌ی تازه منتشر شود.`);
    }
  }
  const text = JSON.stringify(next, null, 2) + '\n';
  console.log(text);
  if (!values.publish) return console.log('فقط پیش‌نمایش بود. برای انتشار --publish را اضافه کنید.');

  writeFileSync(FILE, text);
  git('add', 'status.json');
  git('commit', '--quiet', '-m', `${command} ${command === 'update' ? target : values.clear ? 'cleared' : 'set'}`);
  git('push', '--quiet');
  // jsDelivr keeps a branch file for hours unless it is asked to drop it.
  await fetch(`https://purge.jsdelivr.net/gh/${REPO}@main/status.json`, { signal: AbortSignal.timeout(15000) }).catch(() => {});
  console.log('منتشر شد. رسیدن به همه‌ی میزبان‌ها تا حدود ۱۰ دقیقه طول می‌کشد: node publish.mjs check');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('✗ ' + e.message); process.exitCode = 1; });
}
