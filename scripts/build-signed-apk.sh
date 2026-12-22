#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -e "console.log(require('./package.json').version)")"
KEYSTORE_DIR="${HOME}/.android-keys"
KEYSTORE_PATH="${VEX_KEYSTORE_PATH:-${CRUST_KEYSTORE_PATH:-${KEYSTORE_DIR}/vex-ai-release.jks}}"
KEY_ALIAS="${VEX_KEY_ALIAS:-${CRUST_KEY_ALIAS:-vexai}}"

if ! command -v java >/dev/null 2>&1 || ! command -v keytool >/dev/null 2>&1; then
  echo "Error: Java JDK (java/keytool) is required to generate and sign release APKs." >&2
  exit 1
fi

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "Error: ANDROID_HOME or ANDROID_SDK_ROOT must be set to compile the Android APK." >&2
  exit 1
fi

mkdir -p "$KEYSTORE_DIR"

if [[ -z "${CRUST_KEYSTORE_PASSWORD:-}" ]]; then
  read -r -s -p "Enter keystore password for ${KEYSTORE_PATH}: " CRUST_KEYSTORE_PASSWORD
  echo
  export CRUST_KEYSTORE_PASSWORD
fi

export CRUST_KEYSTORE_PATH="$KEYSTORE_PATH"
export CRUST_KEY_ALIAS="$KEY_ALIAS"
export CRUST_KEY_PASSWORD="${CRUST_KEY_PASSWORD:-$CRUST_KEYSTORE_PASSWORD}"

if [[ ! -f "$KEYSTORE_PATH" ]]; then
  echo "Generating new release keystore outside repository at ${KEYSTORE_PATH}..."
  keytool -genkeypair -v \
    -keystore "$KEYSTORE_PATH" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$CRUST_KEYSTORE_PASSWORD" \
    -keypass "$CRUST_KEY_PASSWORD" \
    -dname "CN=VEX AI, OU=Mobile, O=VEX AI, L=Manila, C=PH"
fi

SHA256_FINGERPRINT="$(keytool -list -v -keystore "$KEYSTORE_PATH" -alias "$KEY_ALIAS" -storepass "$CRUST_KEYSTORE_PASSWORD" | awk '/SHA256:/ {print $2; exit}')"
echo "Release SHA-256 certificate fingerprint: ${SHA256_FINGERPRINT}"
echo "Set ANDROID_SHA256_FINGERPRINTS=${SHA256_FINGERPRINT} on your live server (or update public/.well-known/assetlinks.json)."

echo "Building web bundle..."
NODE_ENV=production npm run build

echo "Syncing Capacitor Android project..."
npx cap sync android

echo "Building signed release APK..."
(cd android && ./gradlew assembleRelease)

RAW_APK="android/app/build/outputs/apk/release/app-release.apk"
if [[ ! -f "$RAW_APK" ]]; then
  echo "Error: Expected release APK not found at ${RAW_APK}." >&2
  exit 1
fi

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT}}"
APKSIGNER="$(find "${SDK_ROOT}/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -n "$APKSIGNER" ]]; then
  echo "Verifying APK signature with apksigner..."
  "$APKSIGNER" verify --verbose --print-certs "$RAW_APK"
else
  echo "Warning: apksigner not found under ${SDK_ROOT}/build-tools; verify signature manually before distributing." >&2
fi

mkdir -p releases public/downloads
OUT_APK="releases/VEX-AI-v${VERSION}.apk"
cp "$RAW_APK" "$OUT_APK"
cp "$RAW_APK" "public/downloads/vex-ai.apk"

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT_APK" > "${OUT_APK}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$OUT_APK" > "${OUT_APK}.sha256"
fi

echo "Signed APK ready: ${OUT_APK}"
if [[ -f "${OUT_APK}.sha256" ]]; then
  cat "${OUT_APK}.sha256"
fi
