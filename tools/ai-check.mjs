// LOOK AT THE LIVE APP AS THE AI CHECK >> view only, no password. How it works: docs/builds/2026-12-31-ai-check-sign-in.md
//
//   MW_AI_CODE=<one-time code> node tools/ai-check.mjs --out /tmp/ai-check [--steps steps.mjs] "Dashboard" "Jobs"
//
// The code comes from the database console:  select mw_private.ai_code('what I am checking');
// It opens each named page from the menu, saves a picture, and prints errors the page reported. --steps names a file whose
// default export is async ({ page, shot, open }) => {}. Pictures hold real client records: keep them out of the repository
// and out of chat, and delete them when done.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SB, ANON } from '../src/session.js';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2), take = (k) => { const i = args.indexOf(k); return i < 0 ? '' : args.splice(i, 2)[1]; };
const out = take('--out') || '/tmp/ai-check', steps = take('--steps'), site = take('--site') || 'https://midwestaios.com', code = process.env.MW_AI_CODE || '';
if (!/^[0-9a-f]{64}$/.test(code)) { console.error('Set MW_AI_CODE to a fresh one-time code.'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = []; let opened = false;
page.on('pageerror', (e) => problems.push('page error: ' + e.message.slice(0, 200)));
page.on('response', (r) => { if (r.status() >= 400) problems.push(r.status() + ' ' + r.request().method() + ' ' + r.url().split('?')[0]); });
const auth = (body) => page.evaluate(async ([url, key, b]) => { const r = await fetch(url, { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; }, [SB + '/functions/v1/mw-auth', ANON, body]);
const shot = async (name) => { const f = path.join(out, name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png'); await page.screenshot({ path: f }); console.log('picture ' + f); };
const open = async (name) => { await page.getByText(name, { exact: true }).first().click(); await page.waitForTimeout(1500); };
let failed = false;
try {
  await page.goto(site, { waitUntil: 'domcontentloaded' });
  const a = await auth({ op: 'ai', code }); if (!a.ok) throw new Error('sign-in ' + a.status + ': ' + a.error);
  opened = true;
  await page.evaluate((u) => sessionStorage.setItem('mw_user', JSON.stringify(u)), a.user);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Dashboard', { exact: true }).first().waitFor({ timeout: 45000 }); await page.waitForTimeout(3000);
  console.log('signed in as ' + a.user.name);
  // The promise, checked on every visit. These match no record, so nothing would change even if the lock were broken.
  const tries = await page.evaluate(async ([sb, key, token]) => {
    const h = { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, t = {};
    for (const [n, m, p, b] of [['change a job', 'PATCH', '/rest/v1/jobs?id=eq.__none__', { name: 'x' }], ['delete a job', 'DELETE', '/rest/v1/jobs?id=eq.__none__'], ['change a document', 'PATCH', '/rest/v1/sops?id=eq.__none__', { title: 'x' }]]) t[n] = (await fetch(sb + p, { method: m, headers: h, body: b && JSON.stringify(b) })).status;
    t['send email'] = (await fetch('/api/send-email', { method: 'POST', headers: h, body: '{}' })).status; return t;
  }, [SB, ANON, a.token.access_token]);
  for (const [n, s] of Object.entries(tries)) { console.log((s >= 400 ? 'refused  ' : 'ALLOWED  ') + n + ' ' + s); if (s < 400) failed = true; }
  problems.length = 0;
  for (const name of args) { await open(name); await shot(name); }
  if (steps) await (await import(pathToFileURL(path.resolve(steps)))).default({ page, shot, open });
} catch (e) { failed = true; console.error('FAILED ' + e.message); await shot('failed').catch(() => {}); }
finally {
  if (opened) { const session = await page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('mw_user')).session; } catch (e) { return ''; } }).catch(() => ''); if (session) console.log('signed out ' + (await auth({ op: 'signout', session }).catch(() => ({}))).ok); }
  await browser.close();
}
console.log(problems.length ? 'problems:\n' + [...new Set(problems)].join('\n') : 'no errors reported by the page');
process.exit(failed ? 1 : 0);
