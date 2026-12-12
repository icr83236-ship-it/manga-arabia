const L = require('./lib.cjs'); const { U } = L;
const { mid, cid1 } = require('./state2.json');
(async () => {
  const c = await L.ctx('phone'); const q = await L.page(c, 'g');
  q.on('response', async r => { if (r.status() >= 400) console.log('RESP', r.status(), r.url().split('/').slice(-2).join('/'), JSON.stringify(r.request().headers()).slice(0, 300), (await r.text()).slice(0, 160)); });
  await q.goto(L.APP + '#/read/' + cid1); await L.ready(q); await q.waitForTimeout(1500);
  await q.goto(L.APP + '#/browse?q=x'); await q.waitForTimeout(1500);
  await L.close();
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
