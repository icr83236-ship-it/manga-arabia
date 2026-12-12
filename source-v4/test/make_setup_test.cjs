// يبني نسخة اختبار من صفحة التجهيز تتصل بخادم الاختبار المحلي بدل supabase.co
const fs = require('fs'); let s = fs.readFileSync(__dirname + '/../dist/setup.html', 'utf8'); const n0 = s.length;
s = s.replace("connect-src 'self' https://*.supabase.co", "connect-src 'self' http://127.0.0.1:54321");
s = s.replace('/^https:\\/\\/[a-z0-9-]{8,40}\\.supabase\\.co$/i', '/^http:\\/\\/127\\.0\\.0\\.1:54321$/');
if (!s.includes('127\\.0\\.0\\.1:54321$') || !s.includes("http://127.0.0.1:54321;") && !s.includes("'self' http://127.0.0.1:54321")) throw new Error('الاستبدال فشل');
fs.writeFileSync(__dirname + '/../dist/setup_test.html', s); console.log('setup_test.html', n0, '->', s.length);
