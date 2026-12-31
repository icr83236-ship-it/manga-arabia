// عالم المانجا — عامل الخدمة (يُولَّد sw.js من هذا الملف عند البناء، فلا تعدّل sw.js يدوياً)
// ١) يفتح الموقع فوراً من الجهاز. كل تحديث يغيّر هذا الملف، فيُنزَّل الموقع الجديد ويتفعّل وحده.
// ٢) يحفظ الصور (الأغلفة والصفحات) فلا تُنزَّل مرتين.
const BUILD = '96c1c9c586e1', API = 'https://qdtibsevlttwwbqyuqia.supabase.co';
const SHELL = 'mw-shell-' + BUILD, IMG = 'mw-img', FONT = 'mw-font', OFFLINE = 'mw-offline';
const IMG_MAX = 400;
const ROOT = self.registration.scope, HTML = ROOT + 'index.html';
const STORED = /\/storage\/v1\/object\/(?:public|sign|authenticated)\//;

self.addEventListener('install', e => e.waitUntil((async () => {
  const r = await fetch(HTML, { cache: 'no-cache' });
  if (!r.ok) throw new Error('shell ' + r.status);
  const text = await r.clone().text();
  // الخادم لم ينشر النسخة الجديدة بعد: تبقى القديمة، ويعيد المتصفح المحاولة لاحقاً
  if (!text.includes('MW_BUILD="' + BUILD + '"')) throw new Error('old shell');
  await (await caches.open(SHELL)).put(HTML, r);
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mw-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const q = e.request; if (q.method !== 'GET') return;
  const u = new URL(q.url);
  if (q.mode === 'navigate') {
    // صفحة الموقع فقط؛ ملف التطبيق وصفحة الخصوصية وغيرها تُطلب من الشبكة كالمعتاد
    if (u.origin + u.pathname === ROOT || u.origin + u.pathname === HTML) e.respondWith(shell(q));
    return;
  }
  if (q.destination === 'image' && u.origin === API && STORED.test(u.pathname)) e.respondWith(image(e, q, u));
  else if (q.destination === 'image' && u.protocol === 'https:' && u.origin !== self.location.origin) e.respondWith(saved(q)); // صور الروابط: من المحفوظ إن وُجدت
  else if (u.hostname === 'fonts.gstatic.com' || u.hostname === 'fonts.googleapis.com') e.respondWith(font(e, q));
});

async function shell(q) {
  const hit = await (await caches.open(SHELL)).match(HTML);
  return hit || fetch(q);
}

// المفتاح بدون رمز التوقيع (يتغيّر كل ساعة) حتى تبقى الصورة محفوظة
async function image(e, q, u) {
  const key = u.origin + u.pathname;
  const keep = await caches.open(IMG);
  const hit = (await (await caches.open(OFFLINE)).match(key)) || (await keep.match(key));
  if (hit) return hit;
  let r;
  try { r = await fetch(q.url, { mode: 'cors', credentials: 'omit' }); } catch { return fetch(q); }
  if (r.ok && (r.headers.get('content-type') || '').startsWith('image/')) e.waitUntil(keep.put(key, r.clone()).then(() => trim(keep)).catch(() => { }));
  return r;
}

async function saved(q) { return (await (await caches.open(OFFLINE)).match(q.url)) || fetch(q); }

// حفظ فصل للقراءة بلا إنترنت (بطلب من الصفحة)
self.addEventListener('message', e => {
  const d = e.data, port = e.ports[0]; if (!d || d.type !== 'mw-save' || !port) return;
  e.waitUntil((async () => {
    const c = await caches.open(OFFLINE); let n = 0;
    try {
      for (const it of d.items) {
        if (!(await c.match(it.key))) {
          const own = new URL(it.url).origin === API;
          let r = await (await caches.open(IMG)).match(it.key);
          if (!r) {
            try { r = await fetch(it.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }); }
            catch (err) { if (own) throw err; r = await fetch(it.url, { mode: 'no-cors', referrerPolicy: 'no-referrer' }); } // خادم خارجي بلا CORS
          }
          if (!r.ok && r.type !== 'opaque') throw new Error('status');
          await c.put(it.key, r);
        }
        port.postMessage({ done: ++n, total: d.items.length });
      }
      port.postMessage({ ok: true });
    } catch (err) {
      port.postMessage({ error: err && err.name === 'QuotaExceededError' ? 'ما كو مساحة كافية بالتلفون.' : 'تعذّر تنزيل الصفحات. تأكد من الإنترنت وحاول مرة ثانية.' });
    }
  })());
});

let puts = 0;
async function trim(c) {
  if (++puts % 25) return;
  const keys = await c.keys();
  for (let i = 0; i < keys.length - IMG_MAX; i++) await c.delete(keys[i]); // الأقدم أولاً
}

async function font(e, q) {
  const c = await caches.open(FONT), hit = await c.match(q.url);
  if (hit) return hit;
  const r = await fetch(q);
  if (r.ok) e.waitUntil(c.put(q.url, r.clone()).catch(() => { }));
  return r;
}
