#!/bin/bash
# 梦语的构建脚本：aapt2 → javac → d8 → zipalign → apksigner，不依赖 gradle。
#
# 所有本机路径都可以用环境变量覆盖，直接跑就用下面这些默认值：
#   ANDROID_SDK / ANDROID_HOME   Android SDK 根目录
#   JAVA_HOME                    JDK 17 根目录
#   PYTHON                       用于往 APK 里塞 dex 的 python（有就够用）
#   KS / KS_PASS / KS_ALIAS      签名文件与口令（KS_PASS 只在这台机器上成立，
#                                换了机器请 export KS_PASS=... 后再跑）
set -e
SDK=${ANDROID_SDK:-${ANDROID_HOME:-/c/Users/chuandu/AppData/Local/Android/Sdk}}
BT=$SDK/build-tools/34.0.0
PLAT=$SDK/platforms/android-34/android.jar
JDK=${JAVA_HOME:-/c/Program Files/Java/jdk-17.0.21.0.3}
PY=${PYTHON:-/c/Users/chuandu/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe}
[ -x "$PY" ] || PY=python
KS=${KS:-mengyu.keystore}
KS_ALIAS=${KS_ALIAS:-mengyu}
KS_PASS=${KS_PASS:-mengyu123456}
cd "$(dirname "$0")"

# ── 两种构建，自动切换 ─────────────────────────────────────────────
# private/purge_frame.txt 在 → 本地完全体，产物 dist/mengyu-1.1.0-local.apk
# private/purge_frame.txt 不在 → 干净版，产物 dist/mengyu-1.1.0.apk（可以提交进仓库）
# 注入只在构建期间存在，脚本退出（含失败中断）时由 trap 清掉。
OUT=mengyu-1.1.0.apk
TOUCHED_ASSET=
cleanup_asset() { [ -n "$TOUCHED_ASSET" ] && rm -f app/assets/purge_frame.txt; return 0; }
trap cleanup_asset EXIT
if [ -f private/purge_frame.txt ]; then
  cp private/purge_frame.txt app/assets/purge_frame.txt
  TOUCHED_ASSET=1
  OUT=mengyu-1.1.0-local.apk
  echo "== 本地完全体：已注入 private/purge_frame.txt"
else
  rm -f app/assets/purge_frame.txt
  echo "== 干净版：不含语境模板"
fi

rm -rf app/build
mkdir -p app/build/compiled app/build/gen app/build/classes app/build/dex dist

echo "== aapt2 compile"
"$BT/aapt2.exe" compile --dir app/res -o app/build/compiled/res.zip

echo "== aapt2 link"
"$BT/aapt2.exe" link \
  -I "$PLAT" \
  --manifest app/AndroidManifest.xml \
  -o app/build/base.apk \
  -A app/assets \
  --java app/build/gen \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code 2 --version-name 1.1.0 \
  app/build/compiled/res.zip

echo "== javac"
"$JDK/bin/javac.exe" --release 8 -encoding UTF-8 \
  -classpath "$PLAT" -d app/build/classes \
  $(find app/src app/build/gen -name '*.java')

echo "== d8"
"$JDK/bin/java.exe" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 \
  --lib "$PLAT" --min-api 26 --release \
  --output app/build/dex $(find app/build/classes -name '*.class')

echo "== 打包 dex"
cp app/build/base.apk app/build/withdex.apk
"$PY" - <<'PY'
import zipfile
p='app/build/withdex.apk'
with zipfile.ZipFile(p,'a',zipfile.ZIP_DEFLATED) as z:
    z.write('app/build/dex/classes.dex','classes.dex')
print('dex added')
PY

echo "== zipalign"
"$BT/zipalign.exe" -f 4 app/build/withdex.apk app/build/aligned.apk

echo "== 签名"
if [ ! -f "$KS" ]; then
  # 没有签名文件就现生成一个，只够自己装着玩。
  # 要发布的话：别用这个自动生成的密钥，先自己生成并保管好。
  "$JDK/bin/keytool.exe" -genkeypair -v -keystore "$KS" -alias "$KS_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=mengyu, OU=local, O=mengyu, L=local, S=local, C=CN" >/dev/null 2>&1
fi
"$BT/apksigner.bat" sign --ks "$KS" --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KS_PASS" --out "dist/$OUT" app/build/aligned.apk

echo "== 结果"
ls -la dist/
"$BT/aapt.exe" dump badging "dist/$OUT" 2>/dev/null | head -4 || true
