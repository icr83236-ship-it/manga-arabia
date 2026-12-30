// ======================================================================
//  القراءة بلا إنترنت (5.0): حفظ الفصل على الجهاز
//  الصور يحفظها عامل الخدمة في ذاكرة دائمة، وبيانات الفصل معها. كل عضو يرى محفوظاته فقط.
// ======================================================================
const OFF_CACHE = 'mw-offline', OFF_STORE = 'mw_off1';
const offSupported = () => 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;
const offUid = () => (session && session.uid) || '-';
const offAll = () => store.json(OFF_STORE, []);
const offList = () => offAll().filter(x => x.uid === offUid());
const offFind = id => offList().find(x => x.id === id);
const offDataUrl = id => new URL('offline-data/' + offUid() + '/' + id, location.href.split(/[?#]/)[0]).href;
const offPageUrl = p => p.url && isExtUrl(p.url) ? p.url : `${BASE}/storage/v1/object/sign/pages/${p.path.split('/').map(encodeURIComponent).join('/')}`;
const offKey = u => { const x = new URL(u); return x.origin === new URL(BASE).origin ? x.origin + x.pathname : x.href; };

async function offData(id) {
  if (!offSupported() || !offFind(id)) return null;
  const r = await (await caches.open(OFF_CACHE)).match(offDataUrl(id));
  return r ? r.json() : null;
}
// يطلب من عامل الخدمة تنزيل الصور (هو لا تقيّده سياسة أمان الصفحة، فيحفظ صور الروابط الخارجية أيضاً)
function offSend(msg, onProgress) {
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!sw) return Promise.reject(mkErr('أعد فتح الموقع مرة واحدة ثم جرّب الحفظ.', 'OFF'));
  return new Promise((res, rej) => {
    const ch = new MessageChannel(); let t;
    const wait = () => { clearTimeout(t); t = setTimeout(() => rej(mkErr('توقف التنزيل. تأكد من الإنترنت وحاول مرة ثانية.', 'OFF')), 60000); };
    ch.port1.onmessage = e => {
      const d = e.data || {}; wait();
      if (d.error) { clearTimeout(t); rej(mkErr(d.error, 'OFF')); }
      else if (d.ok) { clearTimeout(t); res(d); }
      else if (onProgress) onProgress(d.done, d.total);
    };
    wait(); sw.postMessage(msg, [ch.port2]);
  });
}
async function offSave(d, urls, onProgress) {
  const pages = d.pages.filter(p => !p.locked);
  const items = pages.map(p => { const url = urls[p.path] || offPageUrl(p); return { url, key: offKey(offPageUrl(p)) }; });
  await offSend({ type: 'mw-save', items }, onProgress);
  const cache = await caches.open(OFF_CACHE);
  await cache.put(offDataUrl(d.chapter.id), new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json' } }));
  const rest = offAll().filter(x => !(x.uid === offUid() && x.id === d.chapter.id));
  rest.unshift({ uid: offUid(), id: d.chapter.id, mid: d.manga.id, title: d.manga.title, number: d.chapter.number, pages: pages.length, keys: items.map(i => i.key), at: Date.now() });
  store.set(OFF_STORE, JSON.stringify(rest));
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); // حتى لا يمسحها المتصفح
}
async function offRemove(id) {
  const e = offFind(id); if (!e) return;
  const rest = offAll().filter(x => !(x.uid === offUid() && x.id === id));
  store.set(OFF_STORE, JSON.stringify(rest));
  const used = new Set(rest.flatMap(x => x.keys || []));
  const cache = await caches.open(OFF_CACHE);
  await cache.delete(offDataUrl(id));
  for (const k of e.keys || []) if (!used.has(k)) await cache.delete(k);
}

route('/offline', async ctx => {
  ctx.title('المحفوظة على التلفون');
  const list = offSupported() ? offList() : [];
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><h1>المحفوظة على التلفون</h1>
    <p class="muted small">تنقرأ بلا إنترنت. تُحفظ من زر التنزيل داخل صفحة القراءة.</p>
    ${list.length ? H`<div class="col" style="gap:8px;margin-top:14px">${list.map(x => H`<div class="q-item"><a class="grow" href="#/read/${x.id}"><b>${x.title}</b><div class="muted small">فصل ${numStr(x.number)} · ${numStr(x.pages)} صفحة</div></a><button class="btn sm ghost" data-act="offDel" data-id="${x.id}">${ic('trash')} حذف</button></div>`)}</div>`
      : empty('لا توجد فصول محفوظة', 'افتح أي فصل واضغط زر التنزيل بأعلى الصفحة.', H`<a class="btn primary" href="#/">تصفح الأعمال</a>`)}
  </div></div>`);
});
ACT.offDel = async el => { await offRemove(el.dataset.id); toast('حُذف من التلفون', 'ok'); render(); };
