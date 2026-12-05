#!/usr/bin/env bash
# Build an Android app.
#   ./build.sh customer debug|release [versionCode] [versionName] [live|testing]
# (support still builds, but is retired: one app does both since 2026-12-03.)
# testing → the app opens testing.protectedcentral.com: a preview to install
#           on a phone before a Play upload. Never upload that build.
# debug   → an .apk anyone can install by tapping it (for trying it on a phone)
# release → the .aab Google Play wants, plus a signed .apk, when ANDROID_KEYSTORE_*
#           are set (README.md, "Signing"); unsigned without them.
# Needs Java 21 and ANDROID_HOME (or the GitHub workflow, which has both).
set -euo pipefail
APP=${1:?customer or support}; KIND=${2:-debug}; VC=${3:-1}; VN=${4:-1.0}; SERVER=${5:-live}
cd "$(dirname "$0")/$APP"
npx cap sync android
# Push alerts only when this build can receive them: asking the plugin without
# google-services.json crashes the app (src/services/nativeApp.ts reads "; push").
CFG=android/app/src/main/assets/capacitor.config.json
if [ -s android/app/google-services.json ]; then
  sed -i.bak -E 's/\(([a-z]+); android\)/(\1; android; push)/' "$CFG" && rm -f "$CFG.bak"
fi
# No errorPath on Android: Capacitor would load it for every failed main-frame
# load and every 4xx/5xx, calling all of them "No connection" (the owner's
# phone, 2026-12-04). customer/android/.../ShellWebViewClient.java shows the
# offline page itself, only when there is no network. The iPhone keeps it.
node -e 'const f=process.argv[1],fs=require("fs"),c=JSON.parse(fs.readFileSync(f,"utf8"));delete c.server.errorPath;fs.writeFileSync(f,JSON.stringify(c,null,"\t")+"\n")' "$CFG"
grep -q '"errorPath"' "$CFG" && { echo "could not take errorPath out of the Android build" >&2; exit 1; }
if [ "$SERVER" = testing ]; then
  sed -i.bak 's#"url": "https://app.protectedcentral.com"#"url": "https://testing.protectedcentral.com"#' "$CFG" && rm -f "$CFG.bak"
  grep -q 'testing.protectedcentral.com"' "$CFG" || { echo "could not point the build at testing" >&2; exit 1; }
  # A preview can be watched from a computer (chrome://inspect, phone on USB).
  node -e 'const f=process.argv[1],fs=require("fs"),c=JSON.parse(fs.readFileSync(f,"utf8"));(c.android ??= {}).webContentsDebuggingEnabled=true;fs.writeFileSync(f,JSON.stringify(c,null,"\t")+"\n")' "$CFG"
  echo "This build opens testing.protectedcentral.com — a preview, not for Google Play. WebView debugging is on."
fi
cd android
chmod +x gradlew
if [ "$KIND" = release ]; then
  ./gradlew --no-daemon -q bundleRelease assembleRelease -PversionCode="$VC" -PversionName="$VN"
  ls -la app/build/outputs/bundle/release/ app/build/outputs/apk/release/
else
  ./gradlew --no-daemon -q assembleDebug -PversionCode="$VC" -PversionName="$VN"
  ls -la app/build/outputs/apk/debug/
fi
