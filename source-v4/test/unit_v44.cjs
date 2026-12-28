// اختبارات الدوال الصافية: كشف الجهاز + فهم أسماء ملفات الرفع السريع
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '../src/js', f), 'utf8');
const ctx = { console, Intl, TextDecoder, Map, Set, store: { get: () => null, set() { } }, navigator: { userAgent: '', platform: '', maxTouchPoints: 0 }, document: { documentElement: { dataset: {} }, addEventListener() { } }, $: () => null, H: () => '', route() { }, OWNER: {}, ACT: {}, FORM: {}, rid: () => Math.random().toString(36).slice(2), arDigits: s => String(s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)), mkErr: m => new Error(m) };
vm.createContext(ctx);
vm.runInContext(src('01_platform.js') + '\n' + src('62_quick.js') + '\nthis.T={detectSkin,qkParseName,qkGroup,qkClassify};', ctx);
const { detectSkin, qkParseName, qkGroup } = ctx.T;
let ok = 0, bad = 0;
const eq = (a, b, n) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x === y) ok++; else { bad++; console.log('FAIL', n, x, '≠', y); } };
const A = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
eq(detectSkin('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1', '', 'iPhone', 5), 'ios', 'iphone chrome');
eq(detectSkin('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', '', 'MacIntel', 5), 'ios', 'ipad desktop mode');
eq(detectSkin('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', '', 'MacIntel', 0), 'ios', 'mac');
eq(detectSkin('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', '', 'Win32', 0), 'ios', 'windows');
eq(detectSkin('Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0', '', 'Linux x86_64', 0), 'ios', 'linux pc');
eq(detectSkin(A, 'SM-S918B', 'Linux armv81', 5), 'samsung', 'galaxy hint');
eq(detectSkin(A.replace('Chrome/131.0', 'SamsungBrowser/27.0 Chrome/125.0'), '', 'Linux', 5), 'samsung', 'samsung browser');
const want = {
  xiaomi: ['2201117TG', 'M2101K6G', '22101316G', '23127PN0CG', 'Mi 11 Lite'], redmi: ['2312DRA50G', '23129RAA4G', 'Redmi Note 12'], poco: ['23049PCD8G', '23013PC75G', 'POCO F5'],
  oppo: ['PHB110'], realme: ['RMX3771'], oneplus: ['CPH2451', 'NE2213', 'LE2123'], vivo: ['V2250', 'vivo 1906'], iqoo: ['I2203'],
  huawei: ['ELS-NX9', 'VOG-L29', 'HUAWEI P30'], infinix: ['Infinix X6831'], tecno: ['TECNO KI7'], itel: ['itel A665L'], motorola: ['moto g84 5G', 'XT2303-2'], nothing: ['A024'], cmf: ['A015'],
  nokia: ['TA-1570'], sony: ['XQ-DQ72'], rog: ['ASUS_AI2401'], redmagic: ['NX769J'], lenovo: ['Lenovo TB-J706F'], material: ['Pixel 9'], samsung: ['K', '', 'SM-X910']
};
for (const [k, list] of Object.entries(want)) for (const m of list) eq(detectSkin(A, m, 'Linux', 5), k, k + ' ' + m);
eq(detectSkin('Mozilla/5.0 (Linux; Android 11; Redmi Note 8 Build/RKQ1) Chrome/96 Mobile', '', 'Linux', 5), 'redmi', 'old UA redmi');

const pn = (s, t, n) => eq(qkParseName(s), { title: t, num: n }, 'name ' + s);
pn('One Piece 05', 'One Piece', 5); pn('One Piece - Chapter 1050', 'One Piece', 1050); pn('ch 3', '', 3); pn('الفصل ١٢', '', 12); pn('ون بيس - فصل 7', 'ون بيس', 7); pn('007', '', 7);
pn('Havoc 3', 'Havoc', 3); pn('Naruto_c012 [Team]', 'Naruto', 12); pn('مغامرة', 'مغامرة', null); pn('Ep.4', '', 4); pn('Title v2', 'Title', 2); pn('10.5', '', 10.5);

const it = p => ({ parts: p.split('/'), size: 1, get: async () => null });
const view = list => qkGroup(list.map(it)).map(g => [g.title, g.chapters.map(c => [c.number, c.pages.map(p => p.parts.at(-1)).join(',')]), g.cover ? g.cover.parts.at(-1) : null]);
eq(view(['X - 2/b.jpg', 'X - 1/10.jpg', 'X - 1/2.jpg', 'X - 1/cover.jpg']), [['X', [[1, '2.jpg,10.jpg'], [2, 'b.jpg']], 'cover.jpg']], 'zips per chapter, natural order');
eq(view(['batch/A/ch1/1.jpg', 'batch/A/ch2/1.jpg', 'batch/B/1/1.jpg', 'batch/B/cover.png']), [['A', [[1, '1.jpg'], [2, '1.jpg']], null], ['B', [[1, '1.jpg']], 'cover.png']], 'folders per manga');
eq(view(['My Manga/Chapter 1/1.jpg', 'My Manga/Chapter 2/1.jpg']), [['My Manga', [[1, '1.jpg'], [2, '1.jpg']], null]], 'one zip per manga');
eq(view(['X - 01/X - 01/1.jpg']), [['X', [[1, '1.jpg']], null]], 'folder repeated inside zip');
eq(view(['01/1.jpg', '02/1.jpg']), [['', [[1, '1.jpg'], [2, '1.jpg']], null]], 'numbers only');
eq(view(['IMG_2.jpeg', 'IMG_1.jpeg']), [['', [[1, 'IMG_1.jpeg,IMG_2.jpeg']], null]], 'loose photos');
console.log(`unit v4.4: ${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
