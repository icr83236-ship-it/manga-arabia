// يبني dist/index.html (ملف واحد) من src/. الاستعمال:
//   node build.cjs --url https://xxxx.supabase.co --key <anon public key> [--out dist/index.html] [--connect http://127.0.0.1:54321]
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const root = __dirname;
const url = (arg('url', process.env.MW_URL || '') || '').replace(/\/+$/, '');
const key = arg('key', process.env.MW_KEY || '') || '';
const out = path.resolve(root, arg('out', 'dist/index.html'));
if (url && !/^https?:\/\/[^\s"'<>\\]+$/.test(url)) throw new Error('bad url');
if (key && !/^[A-Za-z0-9._\-]+$/.test(key)) throw new Error('bad key');
if (key && /^sb_secret_/.test(key)) throw new Error('هذا مفتاح سرّي (secret)! لا يوضع في الموقع أبداً. استعمل المفتاح العام فقط: «Publishable key» أو «anon public».');
if (key && /service_role/.test(Buffer.from(key.split('.')[1] || '', 'base64').toString('utf8'))) throw new Error('هذا مفتاح service_role! لا يوضع في الموقع أبداً. استخدم anon public.');
let origin = ''; try { origin = url ? new URL(url).origin : ''; } catch { throw new Error('bad url'); }
let css = ['src/app.css', 'src/skins.css', 'src/fx.css', 'src/brands.css', 'src/reader.css'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const files = fs.readdirSync(path.join(root, 'src/js')).filter(f => f.endsWith('.js')).sort();
let js = '(function(){\n"use strict";\n' + files.map(f => '// ---- ' + f + '\n' + fs.readFileSync(path.join(root, 'src/js', f), 'utf8')).join('\n') + '\n})();\n';
// تصغير الملف (يقلّل حجم التنزيل). esbuild اختياري: بدونه يُبنى الموقع بلا تصغير
let esbuild = null; try { esbuild = require(require.resolve('esbuild', { paths: [root, process.env.MW_TOOLS || '/tmp/tools'] })); } catch { }
const rawJs = js; // للفحص الثابت في الاختبارات
if (esbuild && !process.argv.includes('--no-min')) {
  js = esbuild.transformSync(js, { loader: 'js', minify: true, charset: 'utf8', legalComments: 'none' }).code;
  css = esbuild.transformSync(css, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' }).code;
}
// رقم النسخة يتغيّر مع أي تغيير في الملفات، وبه يعرف عامل الخدمة أن هناك تحديثاً
const shell = fs.readFileSync(path.join(root, 'src/shell.html'), 'utf8');
const BUILD = crypto.createHash('sha256').update([css, js, shell, url, key].join('\n')).digest('hex').slice(0, 12);
const early = 'window.MW_BUILD="' + BUILD + '";window.MW_CONFIG=' + JSON.stringify({ url, key }).replace(/</g, '\\u003c') + ';try{var t=localStorage.getItem("mw_theme");if(t!=="light"&&t!=="dark")t="dark";document.documentElement.setAttribute("data-theme",t)}catch(e){}';
const h = s => "'sha256-" + crypto.createHash('sha256').update(s, 'utf8').digest('base64') + "'";
const extra = arg('connect', '');
const conn = [origin, extra].filter(Boolean).join(' ');
const csp = ["default-src 'none'", `script-src 'self' ${h(early)} ${h(js)}`, "style-src 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
  `img-src 'self' data: blob: https:${origin ? ' ' + origin : ''}`, `media-src 'self' blob:${origin ? ' ' + origin : ''}`, `connect-src 'self'${conn ? ' ' + conn : ''}`, "base-uri 'none'", "object-src 'none'", "form-action 'none'", "worker-src 'self'"].join('; ');
let html = shell;
// ملاحظة: نستعمل دوال في replace حتى لا تُفسَّر الرموز $ داخل الشيفرة
html = html.replace('__PRECONNECT__', () => origin ? `<link rel="preconnect" href="${origin}" crossorigin>\n` : '').replace('__CSP__', () => csp).replace('__CSS__', () => css).replace('__EARLY__', () => early).replace('__JS__', () => js);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
fs.writeFileSync(path.join(path.dirname(out), '.app.js'), rawJs);
fs.writeFileSync(path.join(path.dirname(out), 'sw.js'), fs.readFileSync(path.join(root, 'src/sw.js'), 'utf8').replace('__BUILD__', () => BUILD).replace('__API__', () => origin));
// قارئ PDF: يُحمَّل عند الحاجة فقط (صفحة رفع PDF)
fs.cpSync(path.join(root, 'vendor/pdfjs'), path.join(path.dirname(out), 'pdfjs-6.5.438'), { recursive: true });
fs.cpSync(path.join(root, 'vendor/face-api'), path.join(path.dirname(out), 'ai'), { recursive: true });
console.log('built', path.relative(root, out), (html.length / 1024).toFixed(1) + ' KB', esbuild ? 'min' : 'NOT-minified', 'build=' + BUILD, url ? 'url=' + origin : '(no config)');
