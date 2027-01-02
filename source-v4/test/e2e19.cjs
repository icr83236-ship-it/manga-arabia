// رابط تطبيق أندرويد: يظهر بمتصفح أندرويد، تحديث داخل نسخة أقدم، ولا يظهر داخل النسخة الحالية
const L = require('./lib.cjs'); const { ok, wait } = L;
(async () => {
  const and = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';
  for (const [name, ua, want] of [['متصفح أندرويد', and, 'تطبيق أندرويد'], ['نسخة أقدم', and + ' MangaArabiaApp/47000', 'تحديث التطبيق'], ['النسخة الحالية', and + ' MangaArabiaApp/51000', ''], ['آيفون', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', '']]) {
    const c = await L.ctx('phone'); const p = await L.page(c, name);
    await p.addInitScript(u => Object.defineProperty(navigator, 'userAgent', { get: () => u }), ua);
    await L.open(p, '#/me'); await p.waitForSelector('#view h1'); await wait(500);
    const a = await p.$('#view a[href="manga-arabia.apk"]');
    ok(want ? !!a && (await a.innerText()).includes(want) : !a, name);
    if (name === 'متصفح أندرويد') await L.shot(p, 'app_card', true);
    await c.close().catch(() => {});
  }
  await L.close(); process.exit(L.summary());
})().catch(e => { console.error(e); process.exit(1); });
