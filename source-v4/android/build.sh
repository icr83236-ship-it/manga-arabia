#!/usr/bin/env bash
# يبني التطبيق محلياً: KEY=key.pk8 CERT=cert.der ./build.sh <versionCode> <versionName> <out.apk>
# مفتاح التوقيع محفوظ في قاعدة البيانات: private.app_signing (لا يُرفع إلى المستودع أبداً)
# الأدوات: apt-get install aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange + JDK
set -euo pipefail
cd "$(dirname "$0")"
J=/usr/lib/android-sdk/platforms/android-23/android.jar; W=$(mktemp -d)
mkdir -p "$W/gen" "$W/cls"
aapt package -f -m -J "$W/gen" -M AndroidManifest.xml -S res -I "$J" -F "$W/u.apk" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code "$1" --version-name "$2"
javac -nowarn --release 8 -encoding utf-8 -cp "$J" -d "$W/cls" "$W"/gen/com/mangaarabia/app/R.java src/com/mangaarabia/app/*.java
dalvik-exchange --dex --output="$W/classes.dex" "$W/cls"
(cd "$W" && aapt add u.apk classes.dex >/dev/null)
zipalign -f -p 4 "$W/u.apk" "$W/a.apk"
apksigner sign --key "$KEY" --cert "$CERT" --out "$3" "$W/a.apk"
apksigner verify "$3"; rm -rf "$W" "$3.idsig"
