#!/bin/bash
# يعيد القاعدة ويشغّل اختبارات المتصفح بالترتيب. الاستعمال: bash test/run_e2e.sh [من] [إلى]   (أرقام المراحل)
cd /home/claude/mw/v4
FROM=${1:-1}; TO=${2:-99}
bash test/up.sh reset >/dev/null || exit 1
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13; do
  [ -f test/e2e$i.cjs ] || continue
  [ $i -lt $FROM ] && continue; [ $i -gt $TO ] && break
  echo "######## e2e$i"; node test/e2e$i.cjs 2>&1 | grep -vE "^\s+(row=|حالات|نوع|أبعاد|الصورة الضخمة|صفحات مكررة)" | tail -${TAIL:-40}
done
