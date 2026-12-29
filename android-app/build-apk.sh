#!/usr/bin/env bash
set -euo pipefail

ANDROID_SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${ANDROID_SDK}/build-tools/35.0.0"
ANDROID_JAR="${ANDROID_SDK}/platforms/android-35/android.jar"

ROOT_DIR="/home/antigravity/android-app"
APP_DIR="${ROOT_DIR}/app"
SRC_DIR="${APP_DIR}/src/main"
BUILD_DIR="${ROOT_DIR}/build"
DIST_DIR="${ROOT_DIR}/dist"
PUBLIC_DIR="/home/antigravity/public"

rm -rf "${BUILD_DIR}"
mkdir -p "${BUILD_DIR}/res_compiled" "${BUILD_DIR}/gen" "${BUILD_DIR}/classes" "${BUILD_DIR}/dex" "${BUILD_DIR}/assets/www" "${DIST_DIR}" "${PUBLIC_DIR}/downloads"

# 1. Bundle latest LarkPulse AI web app into Android assets/www (excluding downloads/)
cp "${PUBLIC_DIR}/index.html" "${PUBLIC_DIR}/manifest.json" "${BUILD_DIR}/assets/www/"
cp -r "${PUBLIC_DIR}/css" "${PUBLIC_DIR}/js" "${PUBLIC_DIR}/icons" "${BUILD_DIR}/assets/www/"

# 2. Compile Android XML resources with aapt2
"${BUILD_TOOLS}/aapt2" compile --dir "${SRC_DIR}/res" -o "${BUILD_DIR}/res_compiled/resources.zip"

# 3. Link manifest, resources, and bundled offline assets into base APK
"${BUILD_TOOLS}/aapt2" link \
  -I "${ANDROID_JAR}" \
  --manifest "${SRC_DIR}/AndroidManifest.xml" \
  -A "${BUILD_DIR}/assets" \
  --java "${BUILD_DIR}/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  -o "${BUILD_DIR}/unsigned.apk" \
  "${BUILD_DIR}/res_compiled/resources.zip"

# 4. Compile Java sources + generated R.java against Android 35 SDK
javac --release 11 \
  -cp "${ANDROID_JAR}" \
  -d "${BUILD_DIR}/classes" \
  "${BUILD_DIR}/gen/com/larkpulse/player/R.java" \
  "${SRC_DIR}/java/com/larkpulse/player/MainActivity.java"

# 5. Convert JVM bytecode to Android Dalvik Executable (classes.dex) with d8
CLASS_FILES=$(find "${BUILD_DIR}/classes" -name "*.class")
"${BUILD_TOOLS}/d8" \
  --min-api 24 \
  --lib "${ANDROID_JAR}" \
  --output "${BUILD_DIR}/dex" \
  ${CLASS_FILES}

# 6. Inject classes.dex into the APK archive
(cd "${BUILD_DIR}/dex" && zip -q -u "${BUILD_DIR}/unsigned.apk" classes.dex)

# 7. Align APK for Android runtime optimization
"${BUILD_TOOLS}/zipalign" -f -p 4 "${BUILD_DIR}/unsigned.apk" "${BUILD_DIR}/aligned.apk"

# 8. Generate debug signing keystore if missing & sign APK (v1 + v2 + v3 schemes)
KEYSTORE="${ROOT_DIR}/larkpulse-debug.keystore"
if [ ! -f "${KEYSTORE}" ]; then
  keytool -genkeypair -v \
    -keystore "${KEYSTORE}" \
    -alias larkpulse \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass larkpulse123 \
    -keypass larkpulse123 \
    -dname "CN=LarkPulse AI, OU=Audio Studio, O=LarkPulse, L=Riyadh, S=Riyadh, C=SA" >/dev/null 2>&1
fi

"${BUILD_TOOLS}/apksigner" sign \
  --ks "${KEYSTORE}" \
  --ks-key-alias larkpulse \
  --ks-pass pass:larkpulse123 \
  --key-pass pass:larkpulse123 \
  --out "${DIST_DIR}/MS-Studio-AI.apk" \
  "${BUILD_DIR}/aligned.apk"

# 9. Verify cryptographic signature & copy into web download endpoint
"${BUILD_TOOLS}/apksigner" verify --verbose "${DIST_DIR}/MS-Studio-AI.apk"
cp "${DIST_DIR}/MS-Studio-AI.apk" "${PUBLIC_DIR}/downloads/MS-Studio-AI.apk"

ls -lh "${DIST_DIR}/MS-Studio-AI.apk"
echo "ANDROID APK BUILD SUCCESS"
