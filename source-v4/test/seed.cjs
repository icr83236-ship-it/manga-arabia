// يملأ قاعدة الاختبار ببيانات واقعية عبر الواجهات العامة فقط (كما يفعل مستخدمون حقيقيون)
const A = require('./api.cjs'), path = require('path'), fs = require('fs');
const IMG = path.join(__dirname, 'img');
async function main() {
  const out = {};
  const code = (await A.sql('select public.bootstrap_owner_invite()')).out;
  let r = await A.signup('owner@mw.test', 'owner-pass-1', { invite_code: code, name: 'المالك', username: 'owner' });
  if (!r.ok) throw new Error('owner signup ' + JSON.stringify(r.body));
  const owner = (await A.login('owner@mw.test', 'owner-pass-1'));
  out.owner = owner;
  const mkInvite = async (role) => (await A.rpc(owner.access_token, 'invite_create', { p_role: role, p_note: 'seed' })).code;
  const people = {};
  for (const [k, role, name] of [['pub1', 'publisher', 'فريق الشمس'], ['pub2', 'publisher', 'مترجم حر'], ['rev1', 'reviewer', 'المراجع علي']]) {
    const inv = await mkInvite(role);
    r = await A.signup(k + '@mw.test', 'pass-' + k + '-1', { invite_code: inv, name, username: k });
    if (!r.ok) throw new Error(k + ' ' + JSON.stringify(r.body));
    people[k] = await A.login(k + '@mw.test', 'pass-' + k + '-1');
  }
  out.people = people;
  const pub = people.pub1.access_token;
  async function mkManga(tok, title, coverN, extra = {}) {
    let m = await A.rpc(tok, 'pub_save_manga', { p: { title, description: 'وصف تجريبي طويل بما يكفي لقبول المانجا في المراجعة، يحكي قصة بطل يبحث عن الحقيقة.', genres: ['أكشن', 'دراما'], author: 'مؤلف', artist: 'رسام', ...extra } });
    const up = await A.upload(tok, 'covers', `${m.id}/c.jpg`, path.join(IMG, `cover${coverN}.jpg`));
    if (!up.ok) throw new Error('cover ' + JSON.stringify(up.body));
    m = await A.rpc(tok, 'pub_save_manga', { p: { id: m.id, cover: `${m.id}/c.jpg` } });
    return m;
  }
  async function mkChapter(tok, mid, num, n = 3, seed = 1) {
    const c = await A.rpc(tok, 'pub_save_chapter', { p: { manga_id: mid, number: num, title: 'الفصل ' + num } });
    const pages = [];
    for (let i = 1; i <= n; i++) {
      const buf = Buffer.concat([fs.readFileSync(path.join(IMG, `c${((seed + i) % 3) + 1}p${i}.jpg`)), Buffer.from(String(num) + '-' + i)]); // يضمن اختلاف التجزئة
      const up = await A.upload(tok, 'pages', `${c.id}/${String(i).padStart(3, '0')}.jpg`, buf);
      if (!up.ok) throw new Error('page ' + JSON.stringify(up.body));
      pages.push({ path: `${c.id}/${String(i).padStart(3, '0')}.jpg`, w: 800, h: 1200, bytes: up.bytes, hash: up.hash });
    }
    await A.rpc(tok, 'pub_set_pages', { p_chapter: c.id, p_pages: pages });
    return c;
  }
  const m1 = await mkManga(pub, 'سيف الفجر', 1);
  const c1 = await mkChapter(pub, m1.id, 1, 3, 1); const c2 = await mkChapter(pub, m1.id, 2, 3, 2);
  out.m1 = m1; out.c1 = c1; out.c2 = c2;
  out.submit = await A.rpc(pub, 'pub_submit_manga', { p_id: m1.id });
  const q = await A.rpc(people.rev1.access_token, 'rev_queue', {});
  out.queue = q;
  out.detail = await A.rpc(people.rev1.access_token, 'rev_detail', { p_type: 'manga', p_id: m1.id });
  out.decide = await A.rpc(owner.access_token, 'rev_decide', { p_type: 'manga', p_id: m1.id, p_decision: 'approved' });
  out.m2 = await mkManga(people.pub2.access_token, 'ظل المدينة', 2);
  out.c3 = await mkChapter(people.pub2.access_token, out.m2.id, 1, 2, 2);
  fs.writeFileSync(path.join(__dirname, 'seed.json'), JSON.stringify(out, null, 1));
  console.log('seed ok', out.m1.id);
}
main().catch(e => { console.error('SEED FAIL', e.message, e.hint); process.exit(1); });
