// يولّد edge/<الدالة>/index.ts من core.mjs (ملف واحد جاهز للنشر على Supabase Edge Functions).
const fs = require('fs'); const path = require('path');
for (const name of ['ai-check', 'signup']) {
  const dir = path.join(__dirname, '..', 'edge', name);
  const core = fs.readFileSync(path.join(dir, 'core.mjs'), 'utf8').replace(/^export /gm, '');
  const out = '// @ts-nocheck\n// ملف مولَّد من core.mjs بواسطة tools/build_edge.cjs — لا تعدّله يدوياً.\n' + core + '\nDeno.serve((req) => handle(req, Deno.env.toObject(), fetch));\n';
  fs.writeFileSync(path.join(dir, 'index.ts'), out);
  console.log(name + '/index.ts', out.length, 'bytes');
}
