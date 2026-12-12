// فحص ساكن: كل data-act له معالج، كل data-form له معالج، كل data-change له معالج
const fs = require('fs'); const js = fs.readFileSync(__dirname + '/../dist/.app.js', 'utf8');
const acts = new Set([...js.matchAll(/data-act="([A-Za-z0-9_]+)"/g)].map(m => m[1]));
const forms = new Set([...js.matchAll(/data-form="([A-Za-z0-9_]+)"/g)].map(m => m[1]));
const changes = new Set([...js.matchAll(/data-change="([A-Za-z0-9_]+)"/g)].map(m => m[1]));
const defA = new Set([...js.matchAll(/\bACT\.([A-Za-z0-9_]+)\s*=/g)].map(m => m[1]));
const defF = new Set([...js.matchAll(/\bFORM\.([A-Za-z0-9_]+)\s*=/g)].map(m => m[1]));
const defC = new Set([...[...js.matchAll(/\bCHG\.([A-Za-z0-9_]+)\s*=/g)].map(m => m[1]), ...[...js.matchAll(/dataset\.change === '([A-Za-z0-9_]+)'/g)].map(m => m[1])]);
let bad = 0;
for (const a of acts) if (!defA.has(a)) { console.log('ACT مفقود:', a); bad++; }
for (const a of forms) if (!defF.has(a)) { console.log('FORM مفقود:', a); bad++; }
for (const a of changes) if (!defC.has(a)) { console.log('CHG مفقود:', a); bad++; }
// ACT dynamic names (data-act="${...}")
const dyn = [...js.matchAll(/data-act="\$\{[^}]+\}"/g)].length; if (dyn) console.log('data-act ديناميكي:', dyn);
console.log('acts', acts.size, 'forms', forms.size, 'changes', changes.size, '| معرَّف: ACT', defA.size, 'FORM', defF.size, 'CHG', defC.size, '| مشاكل:', bad);
// معرفات دوال غير معرّفة (فحص تقريبي بالـ node --check لا يلتقطها): نحمّل الملف ببيئة وهمية
// نص HTML عادي (بين علامات اقتباس) داخل قالب H يُهرَّب فيظهر للمستخدم كنص خام: يجب أن يكون H`...` أو raw(...)
{
  let n = 0;
  for (const f of fs.readdirSync(__dirname + '/../src/js').sort()) {
    const lines = fs.readFileSync(__dirname + '/../src/js/' + f, 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (!/\$\{/.test(l)) return;
      for (const m of l.matchAll(/(\?|:|\|\||&&)\s*(['"])<[a-zA-Z]/g)) {
        const before = l.slice(0, m.index);
        if (/innerHTML\s*=/.test(before) || /raw\(/.test(before.slice(-40))) continue;
        console.log('HTML نصي غير مهرّب محتمل:', f + ':' + (i + 1), l.trim().slice(m.index > 40 ? m.index - 20 : 0, m.index + 60)); n++;
      }
    });
  }
  console.log('فحص HTML النصي داخل القوالب | مشاكل:', n); if (n) process.exitCode = 1;
}
