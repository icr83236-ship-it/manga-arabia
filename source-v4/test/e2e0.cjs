const L = require('./lib.cjs');
(async () => {
  const c = await L.ctx('desktop'); const p = await L.page(c);
  await p.goto(L.APP); await p.waitForFunction(() => window.__mwBooted, null, { timeout: 8000 });
  console.log('url', p.url(), '| title', await p.title());
  await L.shot(p, 'e0_join');
  console.log((await p.innerText('#view')).slice(0, 600));
  await L.close(); process.exit(L.summary());
})();
