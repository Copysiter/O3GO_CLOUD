#!/usr/bin/env bash
# Build from source using Android SDK Platform 35, build-tools 35 and a JDK.
set -euo pipefail
cd "$(dirname "$0")"
tools=${BUILD_TOOLS:-"$ANDROID_HOME/build-tools/35.0.0"}
platform=${ANDROID_JAR:-"$ANDROID_HOME/platforms/android-35/android.jar"}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/classes"
"$tools/aapt2" compile --dir res -o "$tmp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest AndroidManifest.xml --java "$tmp" -A assets -o "$tmp/base.apk" "$tmp/res.zip"
javac --release 8 -cp "$platform" -d "$tmp/classes" ./*.java "$tmp/app/cloudephones/home/R.java"
"$tools/d8" --min-api 31 --lib "$platform" --output "$tmp" "$tmp"/classes/app/cloudephones/home/*.class
(cd "$tmp" && zip -q -0 base.apk classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
: "${HOME_KEYSTORE:?Set HOME_KEYSTORE to the path to your private signing key}"
: "${HOME_STOREPASS:?Set HOME_STOREPASS to the keystore password}"
"$tools/apksigner" sign --ks "$HOME_KEYSTORE" --ks-pass env:HOME_STOREPASS --out "$tmp/home.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify "$tmp/home.apk"
cp "$tmp/home.apk" ../cloudphones/home.apk
