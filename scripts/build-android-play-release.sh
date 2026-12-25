#!/usr/bin/env bash
# ==============================================================================
# build-android-play-release.sh — Compilación reproducible AAB con R8 + mapping
# ==============================================================================
# Uso:
#   bash scripts/build-android-play-release.sh <nova|avofruit> <versionName> <versionCode>
#
# Ejemplo:
#   bash scripts/build-android-play-release.sh nova 1.0.1 2
#   bash scripts/build-android-play-release.sh avofruit 1.0.1 2
# ==============================================================================
set -euo pipefail

BRAND="${1:-}"
VERSION_NAME="${2:-1.0.1}"
VERSION_CODE="${3:-2}"

if [[ "$BRAND" != "nova" && "$BRAND" != "avofruit" ]]; then
  echo "Uso: bash scripts/build-android-play-release.sh <nova|avofruit> <versionName> <versionCode>" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

COMMIT_SHORT="$(git rev-parse --short HEAD)"
KS_DIR="/Users/edinson/Documents/Desarrollo/play-keystores"
PEPPER="bc847308a05efc5916ab62e806665f402290da4c56f46aeb"

if [ "$BRAND" = "nova" ]; then
  APP_SLUG="nova-app"
  APP_ID="com.novacoreperu.novaapp"
  API_URL="https://api.novacoreperu.com"
  SETTINGS_REMOTE="/opt/nova/nova-api.appsettings.json"
  KS_ENV="$KS_DIR/novaapp-upload.env"
else
  APP_SLUG="avoprime-app"
  APP_ID="com.novacoreperu.avoprimeapp"
  API_URL="https://api.avoprime.net"
  SETTINGS_REMOTE="/opt/nova/avoprime-api.appsettings.json"
  KS_ENV="$KS_DIR/avoprime-upload.env"
fi

[ -r "$KS_ENV" ] || { echo "ERROR: No existe $KS_ENV" >&2; exit 1; }

OUT_DIR="$REPO_ROOT/store-assets/releases/${APP_SLUG}/${VERSION_NAME}-vc${VERSION_CODE}-${COMMIT_SHORT}"
mkdir -p "$OUT_DIR"

trap 'node "$REPO_ROOT/scripts/set-branding.mjs" nova >/dev/null 2>&1 || true' EXIT

echo "==> [1/4] Aplicando branding '$BRAND' ($APP_ID v${VERSION_NAME} vc=${VERSION_CODE})..."
node scripts/set-branding.mjs "$BRAND"
rm -rf "${TMPDIR:-/tmp}"/metro-* "${TMPDIR:-/tmp}"/haste-map-* .expo/cache

echo "==> [2/4] Obteniendo TrustedPublicKeys desde VPS..."
KEYS_JSON="$(ssh root@169.58.36.168 "python3 -c 'import json; d=json.load(open(\"$SETTINGS_REMOTE\")); print(json.dumps(d[\"Licensing\"][\"TrustedPublicKeys\"]))'")"

set -a
source "$KS_ENV"
set +a

export EXPO_PUBLIC_API_URL="$API_URL"
export EXPO_PUBLIC_PASSWORD_PEPPER="$PEPPER"
export EXPO_PUBLIC_LICENSE_ENFORCEMENT="true"
export EXPO_PUBLIC_LICENSE_KEYS_JSON="$KEYS_JSON"

echo "==> [3/4] Compilando AAB release con R8 (minifyEnabled + shrinkResources)..."
cd android
./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:bundleRelease \
  -PNOVA_APP_ID="$APP_ID" \
  -PNOVA_VERSION_CODE="$VERSION_CODE" \
  -PNOVA_VERSION_NAME="$VERSION_NAME" \
  --no-daemon
cd "$REPO_ROOT"

AAB_DEST="$OUT_DIR/${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}.aab"
MAP_DEST="$OUT_DIR/mapping.txt"

cp android/app/build/outputs/bundle/release/app-release.aab "$AAB_DEST"
cp android/app/build/outputs/mapping/release/mapping.txt "$MAP_DEST"

echo "==> [4/4] Generando SHA-256 y validando artefactos..."
(
  cd "$OUT_DIR"
  shasum -a 256 "$(basename "$AAB_DEST")" "mapping.txt" > SHA256SUMS.txt
)
cat "$OUT_DIR/SHA256SUMS.txt"
ls -lh "$AAB_DEST" "$MAP_DEST"
echo "==> Completado: $OUT_DIR"
