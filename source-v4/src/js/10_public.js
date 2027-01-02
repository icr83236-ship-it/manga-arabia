// ======================================================================
//  الصفحات العامة: الرئيسية، التصفح، صفحة المانجا، التعليقات، الناشر، العضو
// ======================================================================

// ---------- الرئيسية: صفحة واحدة متصلة — البانر يذوب بالصفحة، والتصنيفات تبدّل القائمة في مكانها ----------
let featTimer = null, homeTab = '';
const HOME_TABS = [['', 'كل المانجا', 'آخر التحديثات', 'updated'], ['trending', 'الأكثر قراءة', 'الأكثر قراءة', 'trending'], ['rating', 'الأعلى تقييماً', 'الأعلى تقييماً', 'rating'], ['new', 'الجديدة', 'أعمال جديدة', 'new']];
const homeTabInfo = k => HOME_TABS.find(t => t[0] === k) || [k, k.slice(2), k.slice(2), 'updated'];
const homeHref = k => k.startsWith('g:') ? '#/browse?g=' + encodeURIComponent(k.slice(2)) : '#/browse?sort=' + homeTabInfo(k)[3];
async function homeCards(ctx, d, k) {
  if (!k) return homeWorks(d).map(ucard);
  const r = await load(ctx, 'search_manga', browseArgs(k.startsWith('g:') ? { g: k.slice(2) } : { sort: homeTabInfo(k)[3] }));
  return r.items.map(m => ucard({ m }));
}
const homeList = (k, cards) => H`<div class="sechead"><h1>${homeTabInfo(k)[2]}</h1><a href="${homeHref(k)}">المزيد</a></div>${cards.length ? H`<div class="ugrid" id="home-works">${cards}</div>` : empty('لا توجد أعمال هنا بعد', '')}`;
ACT.homeTab = async el => {
  const k = el.dataset.k, box = $('#home-list'); if (!box) return;
  homeTab = k; const tok = navTok;
  $$('.quick [data-act=homeTab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k ? 'true' : 'false'));
  box.setAttribute('aria-busy', 'true');
  const d = await load({ tok }, 'home_data'), cards = await homeCards({ tok }, d, k);
  if (homeTab === k && box.isConnected) { box.innerHTML = String(homeList(k, cards)); box.removeAttribute('aria-busy'); }
};
route('/', async ctx => {
  const [d, cont] = await Promise.all([load(ctx, 'home_data'), me ? load(ctx, 'continue_reading', { p_limit: 10 }).catch(() => []) : Promise.resolve([])]);
  ctx.title('');
  const works = homeWorks(d), featured = d.featured || [];
  // السلايدر: ما ميّزه المالك، وإلا أحدث الأعمال إذا كانت عملين أو أكثر (عمل واحد يجعل الرئيسية كأنها صفحته)
  const slides = featured.length ? featured : works.length >= 2 ? works.slice(0, 5).map(w => w.m) : [];
  const nothing = !works.length && !slides.length;
  if (homeTab.startsWith('g:') && !((site && site.genres) || []).includes(homeTab.slice(2))) homeTab = '';
  const cards = nothing ? [] : await homeCards(ctx, d, homeTab);
  const joinCta = !me && site && site.open_signup ? H`<div class="panel join-cta"><div class="grow"><b>انضم لعالم المانجا</b><div class="muted small">أنشئ حساباً مجانياً لحفظ مكتبتك ومتابعة قراءتك من أي جهاز.</div></div><a class="btn primary" href="#/join">إنشاء حساب</a></div>` : '';
  let head = '', body = '';
  if (nothing) {
    const role = me && me.role;
    head = H`<div class="hero"><div class="tone"></div><div class="wrap hero-plain"><h1>${(site && site.name) || 'عالم المانجا'}</h1><p>اقرأ المانجا بالعربية من ناشرين موثّقين، وتابع جديدك أولاً بأول.</p>
      <form class="searchbar" data-form="homesearch" role="search"><input type="search" name="q" placeholder="ابحث عن مانجا" aria-label="بحث"><button class="btn primary">بحث</button></form></div></div>`;
    body = H`${joinCta}${empty('لا توجد مانجا منشورة بعد', role === 'owner' ? 'ادعُ أول ناشر من لوحة الإدارة ← الدعوات، وسيظهر عمله هنا بعد المراجعة.' : role === 'publisher' ? 'ابدأ بإضافة أول عمل لك من لوحة الناشر.' : 'عُد قريباً. الأعمال تظهر هنا بعد مراجعتها.',
      role === 'owner' ? H`<a class="btn primary" href="#/admin?tab=invites">إنشاء دعوة</a>` : role === 'publisher' ? H`<a class="btn primary" href="#/dash/manga/new">إضافة مانجا</a>` : '')}`;
  } else {
    head = slides.length ? H`<div class="slider" id="slider" aria-label="أعمال مختارة"><div class="track">${slides.map(bannerSlide)}</div>
      ${slides.length > 1 ? H`<div class="feat-dots">${slides.map((m, i) => H`<button type="button" data-slide="${i}" ${i ? '' : raw('aria-current="true"')} aria-label="الشريحة ${i + 1}"></button>`)}</div>` : ''}</div>` : '';
    const chip = (k, v) => H`<button type="button" class="chip" data-act="homeTab" data-k="${k}" aria-pressed="${homeTab === k ? 'true' : 'false'}">${v}</button>`;
    body = H`
      <nav class="quick" aria-label="تصنيفات">${HOME_TABS.map(t => chip(t[0], t[1]))}${((site && site.genres) || []).map(g => chip('g:' + g, g))}</nav>
      ${cont.length ? H`<div class="sechead"><h2>تابع القراءة</h2><a href="#/library">مكتبتي</a></div><div class="cont">${cont.map(c => H`<a href="#/read/${c.chapter_id}">${cover(c.manga, { print: false })}<div class="grow"><b>${c.manga.title}</b><div class="muted small">الفصل ${numStr(c.number)} · صفحة ${(c.page || 0) + 1}</div><div class="faint tiny">${ago(c.at)}</div></div></a>`)}</div>` : ''}
      <section id="home-list">${homeList(homeTab, cards)}</section>
      ${joinCta}
      <div id="home-reels"></div>
      ${d.stats ? H`<p class="muted small center" style="margin-top:34px">${d.stats.mangas} مانجا · ${d.stats.chapters} فصل · ${d.stats.publishers} ناشر</p>` : ''}`;
  }
  if (!ctx.show(H`${head}<div class="page home"><div class="wrap">${ageNudge()}${body}</div></div>`)) return;
  loadHomeReels(ctx);
  if (!ctx.soft) warmUp(works.map(w => w.m));
  const sl = $('#slider'); if (sl) sliderInit(sl);
});
// قائمة المانجا في الرئيسية: كل عمل مرة واحدة مع أحدث فصل له، الأحدث تحديثاً أولاً
function homeWorks(d) {
  const seen = new Map();
  (d.latest || []).forEach(x => { if (!seen.has(x.manga.id)) seen.set(x.manga.id, { m: x.manga, ch: x.chapter }); });
  (d.new || []).forEach(m => { if (!seen.has(m.id)) seen.set(m.id, { m }); });
  return [...seen.values()].slice(0, 24);
}
// بطاقة «آخر التحديثات»: الغلاف كاملاً، رقم أحدث فصل عليه، والاسم فوق ظل في أسفله
function ucard({ m, ch }) {
  const fresh = ch && ch.published_at && Date.now() - new Date(ch.published_at).getTime() < 72 * 3600e3;
  return H`<a class="mcard ucard" href="#/manga/${m.id}"><span class="art">${cover(m, { print: false })}${ch ? H`<span class="chbadge ${fresh ? 'fresh' : ''}">فصل ${numStr(ch.number)}</span>` : ''}${ageBadge(m.age)}${m.pro ? proBadge() : ''}<span class="shade"></span><h3>${m.title}</h3></span>
    <span class="sub">${+m.rating > 0 ? raw(`<span class="r">${starSvg(1)}${numStr(+m.rating)}</span>`) : ''}<span>${ch && ch.published_at ? ago(ch.published_at) : (m.chapters || 0) + ' فصل'}</span></span></a>`;
}
function bannerSlide(m) {
  return H`<a class="slide feat" href="#/manga/${m.id}"><span class="bg" aria-hidden="true">${cover(m, { print: false, lazy: false })}</span>
    <span class="poster" aria-hidden="true">${cover(m, { print: false, lazy: false })}</span>
    <span class="info"><h1>${m.title}</h1><span class="meta">${(m.genres || []).slice(0, 2).join(' · ')}</span><span class="meta">${+m.rating > 0 ? '★ ' + numStr(+m.rating) + ' · ' : ''}${m.chapters || 0} فصل</span><span class="go">اقرأ الآن</span></span></a>`;
}
function sliderInit(sl) {
  const track = $('.track', sl), slides = $$('.slide', track), dots = $$('[data-slide]', sl); if (slides.length < 2) return;
  let cur = 0, held = 0, raf = 0;
  const offset = el => { const t = track.getBoundingClientRect(), r = el.getBoundingClientRect(); return (r.left + r.width / 2) - (t.left + t.width / 2); };
  const to = i => { cur = (i + slides.length) % slides.length; track.scrollBy({ left: offset(slides[cur]), behavior: 'smooth' }); };
  const mark = () => { raf = 0; let best = 0, d = Infinity; slides.forEach((s, i) => { const x = Math.abs(offset(s)); if (x < d) { d = x; best = i; } }); cur = best; dots.forEach((b, i) => { if (i === best) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }); };
  track.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(mark); }, { passive: true });
  ['pointerdown', 'touchstart', 'wheel'].forEach(e => track.addEventListener(e, () => { held = Date.now(); }, { passive: true }));
  dots.forEach(b => b.addEventListener('click', () => { held = Date.now(); to(+b.dataset.slide); }));
  clearInterval(featTimer);
  featTimer = setInterval(() => { if (!document.hidden && Date.now() - held > 8000 && sl.getBoundingClientRect().bottom > 80 && !matchMedia('(prefers-reduced-motion: reduce)').matches) to(cur + 1); }, 5500);
  onCleanup(() => clearInterval(featTimer));
}
FORM.homesearch = (f, v) => go('#/browse' + qs({ q: v.q }));

// ---------- التصفح والبحث ----------
const SORTS = { updated: 'الأحدث تحديثاً', new: 'الأحدث إضافة', trending: 'الأكثر قراءة', rating: 'الأعلى تقييماً', views: 'الأكثر مشاهدة', alpha: 'أبجدياً' };
route('/browse', async ctx => {
  const q = ctx.q; const genres = (q.g || '').split(',').filter(Boolean);
  const page = Math.max(1, +q.page || 1);
  const args = browseArgs(q);
  ctx.title('تصفح');
  const frame = (inner) => H`<div class="page"><div class="wrap"><h1>تصفح المانجا</h1>
    <form class="col" data-form="browse" role="search" style="margin:14px 0">
      <div class="row"><input type="search" name="q" value="${q.q || ''}" placeholder="اسم المانجا، المؤلف، الناشر…" aria-label="بحث"><button class="btn primary" type="submit">بحث</button></div>
      <details ${(genres.length || q.s || q.l || q.c || q.r) ? 'open' : ''}><summary class="btn sm" style="display:inline-flex;margin:4px 0">تصفية وترتيب</summary>
        <div class="panel" style="margin-top:8px"><div class="lbl" style="margin-bottom:8px">التصنيفات</div>
        <div class="row wrap-r" style="gap:8px;margin-bottom:14px">${((site && site.genres) || []).map(g => H`<label class="chip ${genres.includes(g) ? 'on' : ''}" style="cursor:pointer"><input type="checkbox" name="g" value="${g}" ${genres.includes(g) ? 'checked' : ''} style="display:none">${g}</label>`)}</div>
        <div class="row wrap-r" style="gap:12px">
          <div class="field grow" style="min-width:140px"><label for="bs">الحالة</label><select id="bs" name="s"><option value="">الكل</option>${Object.entries(WORK).map(([k, v]) => H`<option value="${k}" ${q.s === k ? 'selected' : ''}>${v}</option>`)}</select></div>
          <div class="field grow" style="min-width:140px"><label for="bl">اللغة</label><select id="bl" name="l"><option value="">الكل</option>${Object.entries(LANGS).map(([k, v]) => H`<option value="${k}" ${q.l === k ? 'selected' : ''}>${v}</option>`)}</select></div>
          <div class="field grow" style="min-width:140px"><label for="br">أقل تقييم</label><select id="br" name="r"><option value="">أي تقييم</option>${[2, 3, 4].map(n => H`<option value="${n}" ${q.r == n ? 'selected' : ''}>${n}+ نجوم</option>`)}</select></div>
          <div class="field grow" style="min-width:140px"><label for="bc">أقل عدد فصول</label><select id="bc" name="c"><option value="">أي عدد</option>${[1, 5, 10, 25, 50].map(n => H`<option value="${n}" ${q.c == n ? 'selected' : ''}>${n}+ فصل</option>`)}</select></div>
          <div class="field grow" style="min-width:140px"><label for="bo">الترتيب</label><select id="bo" name="sort">${Object.entries(SORTS).map(([k, v]) => H`<option value="${k}" ${(q.sort || 'updated') === k ? 'selected' : ''}>${v}</option>`)}</select></div>
        </div><div class="row"><button class="btn primary" type="submit">تطبيق</button><a class="btn ghost" href="#/browse">مسح الكل</a></div></div></details>
    </form><div id="br-res">${inner}</div></div></div>`;
  if (!ctx.soft && !ctx.show(frame(spinner()))) return;
  const d = await load(ctx, 'search_manga', args);
  if (!ctx.live()) return;
  const results = d.items.length ? H`<p class="muted small" style="margin-bottom:12px">${d.total} نتيجة</p><div class="grid">${d.items.map(mcard)}</div>${pager(page, d.total, d.per || 24, 'brPage')}`
    : empty('لا توجد نتائج', 'جرّب كلمات أخرى أو خفّف التصفية.', H`<a class="btn" href="#/browse">مسح البحث</a>`);
  if (ctx.soft) ctx.show(frame(results)); else $('#br-res').innerHTML = results;
  $$('label.chip input[name=g]').forEach(i => i.addEventListener('change', () => i.parentElement.classList.toggle('on', i.checked)));
});
function browseArgs(q) {
  return { p_q: q.q || '', p_genres: (q.g || '').split(',').filter(Boolean), p_status: q.s || null, p_lang: q.l || null, p_min_chapters: +q.c || 0, p_min_rating: +q.r || 0, p_sort: q.sort || 'updated', p_page: Math.max(1, +q.page || 1), p_per: 24 };
}
FORM.browse = (f, v) => {
  const g = $$('input[name=g]:checked', f).map(i => i.value);
  go('#/browse' + qs({ q: v.q, g, s: v.s, l: v.l, r: v.r, c: v.c, sort: v.sort && v.sort !== 'updated' ? v.sort : '' }));
};
ACT.brPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/browse' + qs(q)); };

// ---------- صفحة المانجا ----------
route('/manga/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const d = await load(ctx, 'get_manga', { p_id: ctx.params.id });
  if (!d) { ctx.title('غير موجودة'); return ctx.show(H`<div class="page"><div class="wrap">${empty('المانجا غير متاحة', 'قد تكون غير منشورة أو أُزيلت.', H`<a class="btn primary" href="#/browse">تصفح الأعمال</a>`)}</div></div>`); }
  if (d.locked) { ctx.title('محتوى مقيّد'); return ctx.show(lockScreen(d.need, '#/browse')); }
  paintManga(ctx, d);
});
function paintManga(ctx, d) {
  const m = d.manga, mine = d.me || {}, lib = mine.library || {}, readSet = new Set(mine.read || []);
  ctx.title(m.title);
  const chs = [...d.chapters].sort((a, b) => b.number - a.number);
  const readable = d.chapters.filter(c => c.status === 'published');
  let cta = null;
  if (mine.progress && mine.progress.chapter_id && readable.find(c => c.id === mine.progress.chapter_id)) { const pc = readable.find(c => c.id === mine.progress.chapter_id); cta = { href: '#/read/' + pc.id, label: 'تابع القراءة — فصل ' + numStr(pc.number) }; }
  else if (readable.length) { const f = [...readable].sort((a, b) => a.number - b.number)[0]; cta = { href: '#/read/' + f.id, label: 'ابدأ القراءة — فصل ' + numStr(f.number) }; }
  const proNo = m.pro && !d.pro_access; // مانجا Pro والقارئ غير مشترك
  if (proNo) cta = { href: me ? '#/pro' : '#/login?next=' + encodeURIComponent('#/pro'), label: 'اشترك لقراءتها' };
  const ex = m.extra || {};
  const notPublic = m.status !== 'approved';
  const kv = [['المؤلف', m.author], ['الرسام', m.artist], ['الحالة', WORK[m.work_status]], ['اللغة', LANGS[m.language] || m.language], ['الاسم الأصلي', ex.original_title], ['سنة الإصدار', ex.year], ['الترخيص', ex.license || RIGHTS_PUBLIC[ex.rights]], ['المصدر', ex.source], ['آخر تحديث', m.last_at ? ago(m.last_at) : null]].filter(x => x[1]);
  const html = H`<div class="page"><div class="wrap">
    ${notPublic ? H`<div class="alert warn" style="margin-bottom:14px"><b>${STATUS_AR[m.status] || m.status}</b> — هذه المانجا غير ظاهرة للزوار${d.can_edit ? H` · <a href="#/dash/manga/${m.id}"><u>فتح في لوحة الناشر</u></a>` : ''}${d.is_staff ? H` · <a href="#/review/manga/${m.id}"><u>صفحة المراجعة</u></a>` : ''}.</div>` : ''}
    <div class="mhead">${cover(m, { lazy: false })}<div>
      <h1>${m.title}</h1>${(m.alt_titles || []).length ? H`<div class="alt">${m.alt_titles.join(' · ')}</div>` : ''}
      <div class="row wrap-r" style="gap:8px;margin-bottom:10px">${stars(m.rating)}<b>${+m.rating > 0 ? numStr(+m.rating) : '—'}</b><span class="muted small">(${m.votes} تقييم)</span><span class="muted small">· ${fmtN(m.views)} مشاهدة</span></div>
      <div class="row wrap-r" style="gap:6px;margin-bottom:12px">${m.pro ? H`<span class="chip prochip">${ic('crown')} Pro</span>` : ''}${+m.age ? H`<span class="chip agechip a${+m.age}" title="الفئة العمرية">${AGE_TXT[+m.age]}</span>` : ''}${(m.genres || []).map(g => H`<a class="chip" href="#/browse?g=${encodeURIComponent(g)}">${g}</a>`)}</div>
      ${d.is_staff ? H`<div class="row wrap-r small" style="gap:8px;margin:-4px 0 10px"><label for="mrate" class="muted">الفئة العمرية (للمراجعين):</label><select id="mrate" data-change="mangaRating" style="width:auto;min-height:36px">${[[0, 'للجميع'], [1, 'من 16'], [2, 'من 18']].map(([k, v]) => H`<option value="${k}" ${+m.age === k ? 'selected' : ''}>${v}</option>`)}</select></div>` : ''}
      ${me && me.role === 'owner' ? H`<label class="check small" style="margin:-4px 0 10px"><input type="checkbox" data-pro-manga="${m.id}" ${m.is_pro ? 'checked' : ''}> مانجا Pro (للمشتركين)${site && !site.pro_on ? H` <a class="muted" href="#/admin?tab=pro">— الاشتراك متوقف، فعّله</a>` : ''}</label>` : ''}
      <div class="row" style="margin-bottom:10px"><a class="row" href="#/publisher/${d.publisher.username}">${avatar(d.publisher)}<b>${m.team || d.publisher.team || d.publisher.name}</b></a>${d.publisher.verified ? verifiedBadge() : ''}</div>
      ${ex.source || ex.rights ? H`<div class="muted small" style="margin:-4px 0 10px">المصدر والترخيص: ${[ex.license || RIGHTS_PUBLIC[ex.rights], ex.source].filter(Boolean).join(' · ')}</div>` : ''}
      <div class="row wrap-r" style="gap:8px;margin:14px 0">
        ${cta ? H`<a class="btn primary" href="${cta.href}">${cta.label}</a>` : H`<span class="chip">لا فصول منشورة بعد</span>`}
        ${me ? H`<button class="btn ${lib.favorite ? 'on' : ''}" data-act="libFav" aria-pressed="${!!lib.favorite}">${ic('heart')} ${lib.favorite ? 'في المفضلة' : 'أضف للمفضلة'}</button>
          <select aria-label="رف المكتبة" data-change="libShelf" style="width:auto"><option value="">خارج المكتبة</option>${[['reading', 'أقرأها'], ['later', 'للقراءة لاحقاً'], ['completed', 'أنهيتها'], ['dropped', 'تركتها']].map(([k, v]) => H`<option value="${k}" ${lib.status === k ? 'selected' : ''}>${v}</option>`)}</select>`
      : H`<a class="btn" href="#/login?next=${encodeURIComponent(location.hash)}">سجّل الدخول لحفظها في مكتبتك</a>`}
        <span class="row" style="gap:0"><button class="btn ghost" data-act="shareManga" aria-label="نسخ الرابط">${ic('link')}</button>
        <button class="btn ghost" data-act="reportTarget" data-type="manga" data-id="${m.id}" data-label="${m.title}" aria-label="إبلاغ">${ic('flag')}</button></span>
      </div>
      ${me && lib.status ? H`<label class="check small muted"><input type="checkbox" data-change="libNotify" ${lib.notify ? 'checked' : ''}> أنبّهني عند صدور فصل جديد</label>` : ''}
    </div></div>
    ${m.description ? H`<div class="panel"><div class="desc ${m.description.length > 280 ? 'clamp' : ''}" id="desc">${m.description}</div>${m.description.length > 280 ? H`<button class="btn sm ghost" data-act="descMore">عرض المزيد</button>` : ''}${kv.length ? H`<dl class="kv">${kv.map(([k, v]) => H`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : ''}${ex.notes ? H`<p class="muted small">${ex.notes}</p>` : ''}</div>` : ''}
    <div class="sechead"><h2>الفصول <span class="muted small">(${chs.length})</span></h2></div>
    ${chs.length ? H`<div class="ch-list">${chs.map(c => H`<a href="#/read/${c.id}" class="${readSet.has(c.id) ? 'read' : ''}"><span class="num">${numStr(c.number)}</span><span class="grow"><b>${c.title}</b>${c.status !== 'published' ? H` ${stChip(c.status)}` : ''}</span><span class="faint tiny">${c.pages} صفحة</span>${proNo ? H`<span title="للمشتركين" class="muted">${ic('lock')}</span>` : ''}<span class="faint tiny">${ago(c.published_at)}</span>${readSet.has(c.id) ? H`<span title="قُرئ" class="muted">${ic('check')}</span>` : ''}</a>`)}</div>` : empty('لا توجد فصول بعد', 'سيظهر هنا كل فصل بعد مراجعته ونشره.')}
    <div class="sechead"><h2>التقييم</h2></div>
    <div class="panel rate-box"><div class="center"><div class="rate-big">${+m.rating > 0 ? numStr(+m.rating) : '—'}</div>${stars(m.rating, true)}<div class="muted small">${m.votes} تقييم</div></div>
      <div><div class="dist">${[5, 4, 3, 2, 1].map(n => { const c = (d.rating_dist || {})[n] || 0; const pc = m.votes ? Math.round(c / m.votes * 100) : 0; return H`<div class="row"><span style="width:14px">${n}</span><div class="bar"><i style="width:${pc}%"></i></div><span style="width:30px;text-align:end">${c}</span></div>`; })}</div>
      <div style="margin-top:14px">${me ? H`<div class="lbl">تقييمك</div><div class="stars big edit" id="myrate">${[1, 2, 3, 4, 5].map(n => H`<button data-act="rate" data-n="${n}" aria-label="${n} نجوم">${raw(starSvg(n <= (mine.rating || 0)))}</button>`)}</div>${mine.rating ? H`<button class="btn sm ghost" data-act="unrate">إزالة تقييمي</button>` : ''}` : H`<a class="muted small" href="#/login?next=${encodeURIComponent(location.hash)}">سجّل الدخول لتقييم المانجا</a>`}</div></div></div>
    <div class="sechead"><h2>التعليقات</h2></div><div id="cm-box" data-cbox></div>
    ${(d.similar || []).length ? H`<div class="sechead"><h2>قد يعجبك أيضاً</h2></div><div class="rail">${d.similar.map(mcard)}</div>` : ''}
  </div></div>`;
  if (!ctx.show(html)) return;
  ctx.mangaData = d; window.__mangaCtx = ctx;
  const box = $('#cm-box'); if (box) { box._cm = { manga: m.id, chapter: null, page: 1, sort: 'new' }; commentsLoad(box); }
}
function curManga() { const c = window.__mangaCtx; return c && c.live() ? c : null; }
async function refreshManga() { const c = curManga(); if (!c) return; const d = await rpc('get_manga', { p_id: c.params.id }); if (d && c.live()) { const y = window.scrollY; c.keepScroll = true; paintManga(c, d); window.scrollTo(0, y); } }
ACT.descMore = el => { const d = $('#desc'); d.classList.toggle('clamp'); el.textContent = d.classList.contains('clamp') ? 'عرض المزيد' : 'عرض أقل'; };
ACT.shareManga = async () => { try { await navigator.clipboard.writeText(location.href); toast('نُسخ الرابط', 'ok'); } catch { prompt('انسخ الرابط:', location.href); } };
ACT.libFav = async () => { const c = curManga(); const lib = (c.mangaData.me || {}).library || {}; await rpc('lib_set', { p_manga: c.params.id, p_patch: { favorite: !lib.favorite } }); await refreshManga(); };
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]'); if (!el) return; const c = curManga(); if (!c) return;
  if (el.dataset.change === 'libShelf') busy(el, async () => { await rpc('lib_set', { p_manga: c.params.id, p_patch: { status: el.value || null } }); await refreshManga(); toast('حُفظ في مكتبتك', 'ok'); });
  if (el.dataset.change === 'mangaRating') busy(el, async () => { await rpc('manga_set_rating', { p_id: c.params.id, p_rating: +el.value }); await refreshManga(); toast('حُدّثت الفئة العمرية', 'ok'); });
  if (el.dataset.change === 'libNotify') busy(el, async () => { await rpc('lib_set', { p_manga: c.params.id, p_patch: { notify: el.checked } }); toast(el.checked ? 'سيصلك تنبيه بالفصول الجديدة' : 'أُوقفت التنبيهات لهذه المانجا', 'ok'); });
});
ACT.rate = async el => { const c = curManga(); await rpc('rate_manga', { p_manga: c.params.id, p_stars: +el.dataset.n }); toast('شكراً لتقييمك', 'ok'); await refreshManga(); };
ACT.unrate = async () => { const c = curManga(); await rpc('unrate_manga', { p_manga: c.params.id }); await refreshManga(); };

// ---------- الإبلاغ ----------
ACT.reportTarget = async el => reportDlg(el.dataset.type, el.dataset.id, el.dataset.label);
async function reportDlg(type, id, label) {
  const reasons = (type === 'comment' || type === 'message' || type === 'reel') ? ['abusive_comment', 'violation', 'other'] : type === 'chapter' ? ['missing_pages', 'duplicate_pages', 'bad_translation', 'violation', 'other'] : ['violation', 'other'];
  const r = await modal('إبلاغ عن ' + REP_TYPE[type], H`<p class="muted small">${label || ''}</p><div class="field"><label for="rr">السبب</label><select id="rr">${reasons.map(k => H`<option value="${k}">${repReasonLabel(k, type)}</option>`)}</select></div>
    <div class="field"><label for="rd">تفاصيل (اختياري)</label><textarea id="rd" maxlength="1000"></textarea></div><div class="field"><label for="re">رابط دليل (اختياري)</label><input type="url" id="re" placeholder="https://" dir="ltr"></div>
    <p class="hint">يصل البلاغ للمراجعين ولا يُحذف أي محتوى تلقائياً. يُتحقق من كل بلاغ يدوياً.</p>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'إرسال البلاغ', cls: 'primary', collect: bg => ({ reason: $('#rr', bg).value, details: $('#rd', bg).value.trim(), evidence: $('#re', bg).value.trim() }) }]);
  if (!r) return;
  const out = await rpc('submit_report', { p_type: type, p_target: id, p_reason: r.reason, p_details: r.details, p_evidence: r.evidence });
  toast(out.message || 'وصل بلاغك. شكراً لك.', 'ok');
}

// ---------- التعليقات ----------
async function commentsLoad(box) {
  const st = box._cm;
  if (site && site.comments_enabled === false) { box.innerHTML = H`<div class="alert">التعليقات متوقفة حالياً.</div>`; return; }
  box.innerHTML = spinner();
  let d; try { d = st.reel ? await rpc('reel_comments', { p_reel: st.reel, p_page: st.page, p_sort: st.sort }) : await rpc('list_comments', { p_manga: st.manga, p_chapter: st.chapter, p_page: st.page, p_sort: st.sort }); } catch (e) { box.innerHTML = H`<div class="alert bad">${e.message}</div>`; return; }
  st.items = d.items; st.total = d.total; st.per = d.per || 20; commentsPaint(box);
}
function commentsPaint(box) {
  const st = box._cm; const kids = {}; const roots = [];
  st.items.forEach(c => { if (c.parent_id) (kids[c.parent_id] = kids[c.parent_id] || []).push(c); else roots.push(c); });
  const staff = me && ['owner', 'reviewer'].includes(me.role);
  const rec = c => {
    const gone = c.deleted ? 'حُذف هذا التعليق.' : (c.hidden && c.body == null) ? 'أخفاه فريق الإشراف.' : null;
    return H`<div class="cm" id="c-${c.id}" data-cid="${c.id}"><div class="head">${avatar(c.user)}<div><a href="#/user/${c.user && c.user.username}"><b>${c.user && c.user.name}</b></a>${c.user && c.user.role ? H` <span class="chip">${ROLE_AR[c.user.role]}</span>` : ''}${c.user && c.user.is_publisher ? H` <span class="chip">ناشر</span>` : ''}<div class="faint tiny">${ago(c.created_at)}${c.edited ? ' · عُدّل' : ''}${c.hidden && staff ? ' · مخفي' + (c.hidden_reason ? ': ' + c.hidden_reason : '') : ''}</div></div></div>
      ${gone ? H`<div class="body gone">${gone}</div>` : H`<div class="body">${c.body}</div>`}
      ${!c.deleted ? H`<div class="acts"><button class="${c.liked ? 'on' : ''}" data-act="cmLike" aria-pressed="${!!c.liked}">${ic('heart')} ${c.likes || ''}</button>
        ${c.depth < 3 && me ? H`<button data-act="cmReply">رد</button>` : ''}${c.mine ? H`<button data-act="cmEdit">تعديل</button><button data-act="cmDel">حذف</button>` : (c.user && c.user.role === 'owner') ? '' : H`<button data-act="reportTarget" data-type="comment" data-id="${c.id}" data-label="${(c.body || '').slice(0, 80)}">إبلاغ</button>`}
        ${staff && !c.mine && !(c.user && c.user.role === 'owner' && me.role !== 'owner') ? (c.hidden ? H`<button data-act="cmUnhide">إظهار</button>` : H`<button data-act="cmHide">إخفاء</button>`) : ''}</div>` : ''}
      ${(kids[c.id] || []).length ? H`<div class="rep">${kids[c.id].map(rec)}</div>` : ''}</div>`;
  };
  box.innerHTML = H`${me ? H`<form data-form="cmPost" class="field"><textarea name="body" maxlength="2000" placeholder="اكتب تعليقاً محترماً…" aria-label="تعليق جديد" required></textarea><div class="row"><button class="btn primary sm">نشر التعليق</button><span class="sp"></span><select name="sort" data-change2="cmSort" aria-label="ترتيب" style="width:auto"><option value="new" ${st.sort === 'new' ? 'selected' : ''}>الأحدث</option><option value="top" ${st.sort === 'top' ? 'selected' : ''}>الأكثر إعجاباً</option></select></div></form>`
    : H`<div class="alert info"><a href="#/login?next=${encodeURIComponent(location.hash)}"><u>سجّل الدخول</u></a> لتكتب تعليقاً.</div>`}
    ${roots.length ? roots.map(rec) : empty('لا توجد تعليقات بعد', 'كن أول من يعلّق.')}${pager(st.page, st.total, st.per, 'cmPage')}`;
}
const cmBox = el => el.closest('[data-cbox]');
FORM.cmPost = async (f, v) => { const box = cmBox(f), st = box._cm; if (st.reel) await rpc('reel_comment_add', { p_reel: st.reel, p_body: v.body }); else await rpc('add_comment', { p_manga: st.manga, p_body: v.body, p_chapter: st.chapter }); if (st.onAdd) st.onAdd(); toast('نُشر تعليقك', 'ok'); st.page = 1; await commentsLoad(box); };
document.addEventListener('change', e => { const el = e.target.closest('[data-change2="cmSort"]'); if (!el) return; const box = cmBox(el); box._cm.sort = el.value; box._cm.page = 1; commentsLoad(box); });
ACT.cmPage = el => { const box = cmBox(el); box._cm.page = +el.dataset.page; return commentsLoad(box); };
ACT.cmLike = async el => { if (!me) return go('#/login'); const c = el.closest('.cm'); const r = await rpc('like_comment', { p_id: c.dataset.cid }); el.classList.toggle('on', r.liked); el.setAttribute('aria-pressed', r.liked); el.innerHTML = ic('heart') + ' ' + (r.likes || ''); };
ACT.cmReply = el => {
  const c = el.closest('.cm'); if ($('form.reply', c)) return;
  const f = document.createElement('form'); f.className = 'field reply'; f.dataset.form = 'cmReply'; f.dataset.parent = c.dataset.cid;
  f.innerHTML = '<textarea name="body" maxlength="2000" required aria-label="ردّك"></textarea><div class="row"><button class="btn primary sm">نشر الرد</button><button type="button" class="btn ghost sm" data-act="cmCancel">إلغاء</button></div>';
  $('.acts', c).after(f); $('textarea', f).focus();
};
ACT.cmCancel = el => el.closest('form').remove();
FORM.cmReply = async (f, v) => { const box = cmBox(f); const st = box._cm; if (st.reel) await rpc('reel_comment_add', { p_reel: st.reel, p_body: v.body, p_parent: f.dataset.parent }); else await rpc('add_comment', { p_manga: st.manga, p_body: v.body, p_chapter: st.chapter, p_parent: f.dataset.parent }); if (st.onAdd) st.onAdd(); toast('نُشر ردّك', 'ok'); await commentsLoad(box); };
ACT.cmEdit = async el => { const c = el.closest('.cm'); const r = await askText('تعديل التعليق', { label: 'نص التعليق', min: 1, max: 2000, ok: 'حفظ', value: ($('.body', c) || {}).textContent || '' }); if (!r) return; await rpc('edit_comment', { p_id: c.dataset.cid, p_body: r.text }); await commentsLoad(cmBox(el)); };
ACT.cmDel = async el => { if (!await confirmDlg('هل تريد حذف تعليقك؟', { danger: true, ok: 'حذف', title: 'حذف التعليق' })) return; const box = cmBox(el); await rpc('delete_comment', { p_id: el.closest('.cm').dataset.cid }); await commentsLoad(box); };
ACT.cmHide = async el => { const box = cmBox(el); const r = await askText('إخفاء التعليق', { label: 'سبب الإخفاء (يُسجَّل في سجل الإدارة)', min: 5, ok: 'إخفاء', danger: true }); if (!r) return; await rpc('comment_hide', { p_id: el.closest('.cm').dataset.cid, p_reason: r.text }); toast('أُخفي التعليق', 'ok'); await commentsLoad(box); };
ACT.cmUnhide = async el => { const box = cmBox(el); await rpc('comment_unhide', { p_id: el.closest('.cm').dataset.cid }); await commentsLoad(box); };

// ---------- صفحة الناشر العامة ----------
route('/publisher/:ref', async ctx => {
  const d = await load(ctx, 'get_publisher', { p_ref: ctx.params.ref });
  if (!d) return ctx.show(H`<div class="page"><div class="wrap">${empty('الناشر غير موجود', 'تأكد من الرابط.', H`<a class="btn primary" href="#/">الرئيسية</a>`)}</div></div>`);
  ctx.title(d.team || d.name);
  const s = d.stats || {};
  ctx.show(H`<div class="page"><div class="wrap">
    <div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap">${avatar(d, true)}<div class="grow" style="min-width:200px"><h1>${d.team || d.name} ${d.verified ? verifiedBadge() : ''}</h1>${d.team ? H`<div class="muted">${d.name}</div>` : ''}<p class="desc muted" style="margin-top:6px">${d.bio || ''}</p>
      <div class="row wrap-r" style="gap:8px;margin-top:10px">${me && !d.is_me ? H`<button class="btn ${d.i_follow ? '' : 'primary'}" data-act="follow" data-id="${d.id}">${d.i_follow ? 'إلغاء المتابعة' : 'تابع الناشر'}</button>` : ''}${d.is_me ? H`<a class="btn" href="#/dash">لوحة الناشر</a>` : ''}
      ${d.role === 'owner' ? '' : H`<button class="btn ghost" data-act="reportTarget" data-type="publisher" data-id="${d.id}" data-label="${d.team || d.name}" aria-label="إبلاغ">${ic('flag')}</button>`}</div></div></div>
    <div class="stats" style="margin-top:18px"><div class="stat"><b>${s.mangas || 0}</b><span>مانجا</span></div><div class="stat"><b>${s.chapters || 0}</b><span>فصل</span></div><div class="stat"><b>${fmtN(s.views)}</b><span>مشاهدة</span></div><div class="stat"><b>${+s.rating > 0 ? numStr(+s.rating) : '—'}</b><span>متوسط التقييم</span></div><div class="stat"><b id="fol">${s.followers || 0}</b><span>متابع</span></div></div>
    <div class="sechead"><h2>أعماله</h2></div>${d.mangas.length ? H`<div class="grid">${d.mangas.map(mcard)}</div>` : empty('لا أعمال منشورة بعد', 'ستظهر هنا بعد القبول.')}
    ${d.latest.length ? H`<div class="sechead"><h2>أحدث الفصول</h2></div><div class="upd">${d.latest.map(x => H`<a href="#/read/${x.chapter.id}">${cover(x.manga, { print: false })}<div class="grow"><b>${x.manga.title}</b><div class="muted small">الفصل ${numStr(x.chapter.number)}</div><div class="faint tiny">${ago(x.chapter.published_at)}</div></div></a>`)}</div>` : ''}
  </div></div>`);
});
ACT.follow = async el => { const r = await rpc('follow_toggle', { p_user: el.dataset.id }); el.textContent = r.following ? 'إلغاء المتابعة' : 'تابع الناشر'; el.classList.toggle('primary', !r.following); const f = $('#fol'); if (f) f.textContent = r.followers; toast(r.following ? 'ستصلك إشعارات أعماله' : 'أُلغيت المتابعة', 'ok'); };

// ---------- ملف عضو ----------
route('/user/:ref', async ctx => {
  const d = await load(ctx, 'get_profile', { p_ref: ctx.params.ref });
  if (!d) return ctx.show(H`<div class="page"><div class="wrap">${empty('العضو غير موجود', '', H`<a class="btn primary" href="#/">الرئيسية</a>`)}</div></div>`);
  ctx.title(d.name); const s = d.stats;
  ctx.show(H`<div class="page"><div class="wrap">
    <div class="row" style="gap:16px;flex-wrap:wrap">${avatar(d, true)}<div class="grow"><h1>${d.name}</h1><div class="muted">@${d.username} ${d.role ? H`<span class="chip">${ROLE_AR[d.role]}</span>` : ''} ${d.is_publisher ? H`<a class="chip" href="#/publisher/${d.username}">صفحة الناشر</a>` : ''}</div><p class="desc muted" style="margin-top:6px">${d.bio || ''}</p>
      <div class="faint small">انضم ${fmtDate(d.joined)}${d.followers ? ' · ' + d.followers + ' متابع' : ''}</div>${d.is_me ? H`<a class="btn sm" style="margin-top:8px" href="#/settings">تعديل الملف</a>` : (me && (!site || site.messages_enabled !== false) ? H`<button class="btn sm primary" style="margin-top:8px" data-act="dmStart" data-id="${d.id}">${ic('chat')} ${d.role === 'owner' ? 'راسل الدعم' : 'مراسلة'}</button>` : '')}</div></div>
    <div id="u-reels"></div>
    ${s ? H`<div class="stats"><div class="stat"><b>${s.read}</b><span>فصل مقروء</span></div><div class="stat"><b>${s.library}</b><span>في المكتبة</span></div><div class="stat"><b>${s.ratings}</b><span>تقييم</span></div><div class="stat"><b>${s.comments}</b><span>تعليق</span></div></div>` : H`<p class="muted small" style="margin-top:12px">أخفى هذا العضو إحصائياته.</p>`}
    ${d.favorites ? H`<div class="sechead"><h2>المفضلة</h2></div>${d.favorites.length ? H`<div class="grid">${d.favorites.map(mcard)}</div>` : empty('لا مفضلات بعد', '')}` : ''}
    ${d.activity && d.activity.length ? H`<div class="sechead"><h2>نشاط حديث</h2></div><div class="panel">${d.activity.map(a => H`<div class="opt-row"><div class="tx">قيّم <a href="#/manga/${a.manga_id}"><b>${a.manga}</b></a> ${stars(a.stars)}</div><span class="faint tiny">${ago(a.at)}</span></div>`)}</div>` : ''}
  </div></div>`);
  loadProfileReels(ctx, d.id);
});
