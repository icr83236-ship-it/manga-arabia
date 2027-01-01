const { chromium, devices } = require('playwright');
const fs = require('fs');
const APP = 'http://127.0.0.1:8099/', API = 'http://127.0.0.1:54321';
const sql = async q => { const r = await fetch(API + '/__test/sql', { method: 'POST', body: q }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
let browser;
async function launch() { if (!browser) browser = await chromium.launch(); return browser; }
async function close() { if (browser) await browser.close(); browser = null; }
async function ctx(kind = 'desktop', opts = {}) {
  const b = await launch();
  const base = kind === 'phone' ? { ...devices['Pixel 7'], locale: 'ar-IQ' } : { viewport: { width: 1280, height: 860 }, locale: 'ar-IQ' };
  return b.newContext({ ...base, deviceScaleFactor: 1, serviceWorkers: 'block', ...opts });
}
const errs = [], httpErrs = [], allPages = [];
const crashShots = async () => { for (const [n, p] of allPages) { try { await p.screenshot({ path: __dirname + '/shots/crash_' + n + '.png' }); console.log('crash shot', n, p.url()); } catch { } } };
async function page(c, name = 'p') {
  const p = await c.newPage(); allPages.push([name, p]);
  p.on('pageerror', e => errs.push(`[${name}] pageerror: ${e.message}`));
  p.on('response', r => { if (r.status() >= 400) { const u = new URL(r.url()); httpErrs.push(`[${name}] ${r.status()} ${r.request().method()} ${u.pathname.replace('/rest/v1/rpc/', 'rpc:')}`); } });
  p.on('console', m => { if (m.type() === 'error') {
          if (/Failed to load resource/.test(m.text())) return; const t = m.text(); if (/fonts\.(googleapis|gstatic)|ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_REFUSED|FAILED)/.test(t) && !/54321/.test(t)) return; errs.push(`[${name}] console: ${t}`); } });
  p.on('requestfailed', r => { const u = r.url(); if (/fonts\.(googleapis|gstatic)|cdn\.example\.org/.test(u)) return; if (p.__expectAbort && /net::ERR_FAILED/.test(r.failure() && r.failure().errorText || '')) return; errs.push(`[${name}] reqfailed: ${r.method()} ${u.slice(0, 120)} ${r.failure() && r.failure().errorText}`); });
  await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  return p;
}
const shot = async (p, n, full) => { await p.screenshot({ path: __dirname + '/shots/' + n + '.png', fullPage: !!full }); };
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
function ok(c, msg) { if (c) { pass++; } else { fail++; fails.push(msg); console.log('  ✗ FAIL:', msg); } }
const summary = () => { if (httpErrs.length) { const c = {}; httpErrs.forEach(e => c[e] = (c[e] || 0) + 1); console.log('HTTP >=400 (للمراجعة، بعضها متوقع):'); Object.entries(c).forEach(([k, v]) => console.log('  ', v + '×', k)); } console.log(`\n=== ${pass} passed, ${fail} failed ===`); if (errs.length) { console.log('JS/console errors:'); [...new Set(errs)].forEach(e => console.log('  ', e)); } return fail + (errs.length ? 1 : 0); };
module.exports = { crashShots, APP, API, sql, launch, close, ctx, page, shot, wait, ok, noRawHtml, summary, errs, devices };
// ---- مساعدات واجهة ----
const U = {
  owner: { email: 'owner@mw.test', password: 'owner-pass-1', name: 'المالك', username: 'owner' },
  pub1: { email: 'pub1@mw.test', password: 'pass-pub1-1', name: 'فريق الشمس', username: 'pub1', role: 'publisher' },
  pub2: { email: 'pub2@mw.test', password: 'pass-pub2-1', name: 'مترجم حر', username: 'pub2', role: 'publisher' },
  rev1: { email: 'rev1@mw.test', password: 'pass-rev1-1', name: 'المراجع علي', username: 'rev1', role: 'reviewer' },
  u1: { email: 'u1@mw.test', password: 'pass-u1-1', name: 'القارئ سامر', username: 'reader1', role: 'user' },
  u2: { email: 'u2@mw.test', password: 'pass-u2-1', name: 'القارئة نور', username: 'reader2', role: 'user' },
};
async function ready(p) { await p.waitForFunction(() => window.__mwBooted, null, { timeout: 10000 }); }
// يتأكد أن الصفحة لا تعرض وسوم HTML خاماً (علامة على نص لم يُمرَّر عبر H)
async function noRawHtml(p, tag) {
  await p.waitForTimeout(250);
  const t = await p.evaluate(() => document.body.innerText.match(/<\/?[a-z]+[ >][^\n]{0,40}|class="[^"]*"/i));
  ok(!t, 'لا HTML خام ظاهر في الصفحة' + (tag ? ' — ' + tag : '') + (t ? ' ← ' + t[0] : ''));
}
async function joinUI(p, code, u) {
  await p.goto(APP + '#/join' + (code ? '?code=' + encodeURIComponent(code) : '')); await ready(p);
  await p.waitForSelector('form[data-form=join]');
  await p.fill('[name=name]', u.name); await p.fill('[name=username]', u.username); await p.fill('[name=email]', u.email);
  await p.fill('[name=password]', u.password); await p.fill('[name=password2]', u.password);
  await p.click('form[data-form=join] button[type=submit]');
}
async function loginUI(p, u, expectFail) {
  await p.goto(APP + '#/login'); await ready(p); await p.waitForSelector('form[data-form=login]');
  await p.fill('[name=email]', u.email); await p.fill('[name=password]', u.password);
  await p.click('form[data-form=login] button[type=submit]');
  if (!expectFail) await p.waitForFunction(() => !location.hash.startsWith('#/login'), null, { timeout: 8000 });
}
const hash = p => p.evaluate(() => location.hash);
const vtext = p => p.innerText('#view');
const token = p => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('mw_session')).access_token; } catch { return null; } });
const rpcIn = (p, fn, args, tok) => p.evaluate(async ([fn, args, tok, api]) => {
  const anon = window.MW_CONFIG.key; const r = await fetch(api + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: anon, ...((tok || /^eyJ/.test(anon)) ? { authorization: 'Bearer ' + (tok || anon) } : {}), 'content-type': 'application/json' }, body: JSON.stringify(args || {}) });
  let j = null; try { j = await r.json(); } catch { } return { status: r.status, body: j };
}, [fn, args, tok, API]);
const modalConfirm = async p => { await p.waitForSelector('.modal'); await p.locator('.modal .acts button').last().click(); await p.waitForSelector('.modal', { state: 'detached' }); };
const modalCancel = async p => { await p.waitForSelector('.modal'); await p.locator('.modal .acts button').first().click(); await p.waitForSelector('.modal', { state: 'detached' }); };
const toasts = p => p.evaluate(() => Array.from(document.querySelectorAll('.toast')).map(t => t.textContent).join('|'));
const open = async (p, h) => { let cur = ''; try { cur = await p.evaluate(() => location.hash); } catch { } await p.goto(APP + h); if (cur === h) await p.reload(); await ready(p); };
Object.assign(module.exports, { open, modalConfirm, modalCancel, toasts, U, ready, joinUI, loginUI, hash, vtext, token, rpcIn });
