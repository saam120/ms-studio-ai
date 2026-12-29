#!/usr/bin/env bash
set -euo pipefail

ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${ANDROID_SDK}/build-tools/35.0.0"
ANDROID_JAR="${ANDROID_SDK}/platforms/android-35/android.jar"
BUNDLETOOL="/home/antigravity/android-app/tools/bundletool-all-1.18.3.jar"

ROOT_DIR="/home/antigravity/android-app"
APP_DIR="${ROOT_DIR}/app"
SRC_DIR="${APP_DIR}/src/main"
BUILD_DIR="${ROOT_DIR}/build-play"
DIST_DIR="${ROOT_DIR}/dist"
PLAY_DIR="/home/antigravity/google-play-release"
PUBLIC_DIR="/home/antigravity/public"

rm -rf "${BUILD_DIR}"
mkdir -p "${BUILD_DIR}/res_compiled" "${BUILD_DIR}/gen" "${BUILD_DIR}/classes" "${BUILD_DIR}/dex" "${BUILD_DIR}/assets/www" "${BUILD_DIR}/module_unpacked" "${DIST_DIR}" "${PLAY_DIR}/assets" "${PUBLIC_DIR}/downloads"

# 1. Bundle latest MS Studio AI web assets
cp "${PUBLIC_DIR}/index.html" "${PUBLIC_DIR}/manifest.json" "${PUBLIC_DIR}/privacy-policy.html" "${BUILD_DIR}/assets/www/"
cp -r "${PUBLIC_DIR}/css" "${PUBLIC_DIR}/js" "${PUBLIC_DIR}/icons" "${BUILD_DIR}/assets/www/"

# 2. Compile Android resources once with aapt2
"${BUILD_TOOLS}/aapt2" compile --dir "${SRC_DIR}/res" -o "${BUILD_DIR}/res_compiled/resources.zip"

# 3. Link in PROTOBUF format for Android App Bundle (.aab)
"${BUILD_TOOLS}/aapt2" link \
  --proto-format \
  -I "${ANDROID_JAR}" \
  --manifest "${SRC_DIR}/AndroidManifest.xml" \
  -A "${BUILD_DIR}/assets" \
  --java "${BUILD_DIR}/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  -o "${BUILD_DIR}/base-proto.apk" \
  "${BUILD_DIR}/res_compiled/resources.zip"

# 4. Compile Java sources + generated R.java for com.msstudio.ai.player
javac --release 11 \
  -cp "${ANDROID_JAR}" \
  -d "${BUILD_DIR}/classes" \
  "${BUILD_DIR}/gen/com/msstudio/ai/player/R.java" \
  "${SRC_DIR}/java/com/msstudio/ai/player/MainActivity.java"

# 5. Dex bytecode via d8
CLASS_FILES=$(find "${BUILD_DIR}/classes" -name "*.class")
"${BUILD_TOOLS}/d8" \
  --release \
  --min-api 24 \
  --lib "${ANDROID_JAR}" \
  --output "${BUILD_DIR}/dex" \
  ${CLASS_FILES}

# 6. Assemble valid Google Play App Bundle module zip (base.zip)
unzip -q "${BUILD_DIR}/base-proto.apk" -d "${BUILD_DIR}/module_unpacked"
mkdir -p "${BUILD_DIR}/module_unpacked/manifest" "${BUILD_DIR}/module_unpacked/dex"
mv "${BUILD_DIR}/module_unpacked/AndroidManifest.xml" "${BUILD_DIR}/module_unpacked/manifest/AndroidManifest.xml"
cp "${BUILD_DIR}/dex/classes.dex" "${BUILD_DIR}/module_unpacked/dex/classes.dex"
(cd "${BUILD_DIR}/module_unpacked" && zip -q -r "${BUILD_DIR}/base.zip" .)

# 7. Build Android App Bundle (.aab) using official Google bundletool
java -jar "${BUNDLETOOL}" build-bundle \
  --modules="${BUILD_DIR}/base.zip" \
  --output="${BUILD_DIR}/MS-Studio-AI-unsigned.aab"

# 8. Generate Google Play Upload Keystore (25 years validity, 2048-bit RSA) if missing
UPLOAD_KEYSTORE="${PLAY_DIR}/ms-studio-upload-key.jks"
if [ ! -f "${UPLOAD_KEYSTORE}" ]; then
  keytool -genkeypair -v \
    -keystore "${UPLOAD_KEYSTORE}" \
    -storetype PKCS12 \
    -alias msstudio-upload \
    -keyalg RSA \
    -keysize 2048 \
    -validity 9125 \
    -storepass MSStudioAI2026! \
    -keypass MSStudioAI2026! \
    -dname "CN=MS Studio AI, OU=Mobile Publishing, O=MS Studio, L=Riyadh, S=Riyadh, C=SA" >/dev/null 2>&1
fi

# 9. Sign Release .aab with jarsigner (SHA256withRSA)
cp "${BUILD_DIR}/MS-Studio-AI-unsigned.aab" "${PLAY_DIR}/MS-Studio-AI-release.aab"
jarsigner -sigalg SHA256withRSA -digestalg SHA-256 \
  -keystore "${UPLOAD_KEYSTORE}" \
  -storepass MSStudioAI2026! \
  -keypass MSStudioAI2026! \
  "${PLAY_DIR}/MS-Studio-AI-release.aab" \
  msstudio-upload >/dev/null

# 10. Validate .aab with official Google bundletool + verify jarsigner signature
java -jar "${BUNDLETOOL}" validate --bundle="${PLAY_DIR}/MS-Studio-AI-release.aab"
jarsigner -verify -certs "${PLAY_DIR}/MS-Studio-AI-release.aab" | head -n 4

# 11. Also build matching signed direct-install release APK using same upload key
"${BUILD_TOOLS}/aapt2" link \
  -I "${ANDROID_JAR}" \
  --manifest "${SRC_DIR}/AndroidManifest.xml" \
  -A "${BUILD_DIR}/assets" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  -o "${BUILD_DIR}/unsigned.apk" \
  "${BUILD_DIR}/res_compiled/resources.zip"
(cd "${BUILD_DIR}/dex" && zip -q -u "${BUILD_DIR}/unsigned.apk" classes.dex)
"${BUILD_TOOLS}/zipalign" -f -p 4 "${BUILD_DIR}/unsigned.apk" "${BUILD_DIR}/aligned.apk"
"${BUILD_TOOLS}/apksigner" sign \
  --ks "${UPLOAD_KEYSTORE}" \
  --ks-key-alias msstudio-upload \
  --ks-pass pass:MSStudioAI2026! \
  --key-pass pass:MSStudioAI2026! \
  --out "${DIST_DIR}/MS-Studio-AI.apk" \
  "${BUILD_DIR}/aligned.apk"
"${BUILD_TOOLS}/apksigner" verify --verbose "${DIST_DIR}/MS-Studio-AI.apk" | grep -E "Verifies|v2 scheme|v3 scheme"

cp "${DIST_DIR}/MS-Studio-AI.apk" "${PUBLIC_DIR}/downloads/MS-Studio-AI.apk"
cp "${PUBLIC_DIR}/privacy-policy.html" "${PLAY_DIR}/privacy-policy.html"

ls -lh "${PLAY_DIR}/MS-Studio-AI-release.aab" "${DIST_DIR}/MS-Studio-AI.apk"
echo "GOOGLE_PLAY_AAB_AND_APK_SUCCESS"
