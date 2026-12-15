// يولّد edge/ai-check/index.ts من core.mjs (ملف واحد جاهز للنشر على Supabase Edge Functions).
const fs = require('fs'); const path = require('path');
const dir = path.join(__dirname, '..', 'edge', 'ai-check');
const core = fs.readFileSync(path.join(dir, 'core.mjs'), 'utf8').replace(/^export /gm, '');
const out = '// @ts-nocheck\n// ملف مولَّد من core.mjs بواسطة tools/build_edge.cjs — لا تعدّله يدوياً.\n' + core + '\nDeno.serve((req) => handle(req, Deno.env.toObject(), fetch));\n';
fs.writeFileSync(path.join(dir, 'index.ts'), out);
console.log('index.ts', out.length, 'bytes');
