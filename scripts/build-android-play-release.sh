#!/usr/bin/env bash
# ==============================================================================
# build-android-play-release.sh — Compilación reproducible AAB + APK con R8
# ==============================================================================
# Genera AAB firmado (con proguard.map embebido para Google Play), APK firmado
# para descarga directa, mapping.txt y hashes SHA-256.
#
# Uso:
#   npm run release:android -- <nova|avofruit|all> <versionName> <versionCode>
#   bash scripts/build-android-play-release.sh all 1.0.5 6
#
# Prerrequisitos (fuera del repositorio):
#   /Users/edinson/Documents/Desarrollo/play-keystores/novaapp-upload.{keystore,env}
#   /Users/edinson/Documents/Desarrollo/play-keystores/avoprime-upload.{keystore,env}
# ==============================================================================
set -eu

TARGET="${1:-}"
VERSION_NAME="${2:-}"
VERSION_CODE="${3:-}"

if [[ "$TARGET" != "nova" && "$TARGET" != "avofruit" && "$TARGET" != "all" ]] || [[ -z "$VERSION_NAME" || -z "$VERSION_CODE" ]]; then
  echo "Uso: bash scripts/build-android-play-release.sh <nova|avofruit|all> <versionName> <versionCode>" >&2
  echo "Ejemplo: npm run release:android -- all 1.0.5 6" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

if [[ -z "${JAVA_HOME:-}" && -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$ANDROID_HOME/platform-tools:$PATH"

VPS_HOST="${VPS_HOST:-root@169.58.36.168}"
KS_DIR="${NOVA_KEYSTORE_DIR:-/Users/edinson/Documents/Desarrollo/play-keystores}"
PEPPER="${EXPO_PUBLIC_PASSWORD_PEPPER:-bc847308a05efc5916ab62e806665f402290da4c56f46aeb}"
COMMIT_SHORT="$(git rev-parse --short HEAD)"

AAB_DIR="$REPO_ROOT/store-assets/aab"
APK_DIR="$REPO_ROOT/store-assets/apk"
mkdir -p "$AAB_DIR" "$APK_DIR"

trap 'node "$REPO_ROOT/scripts/set-branding.mjs" nova >/dev/null 2>&1 || true' EXIT

build_one() {
  local BRAND="$1"
  local APP_SLUG APP_ID API_URL SETTINGS_REMOTE KS_ENV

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

  [ -r "$KS_ENV" ] || { echo "ERROR: No existe o no es legible $KS_ENV" >&2; exit 1; }

  echo "============================================================"
  echo "==> [1/4] Branding '$BRAND' ($APP_ID v${VERSION_NAME} vc=${VERSION_CODE} @ ${COMMIT_SHORT})"
  echo "============================================================"
  cd "$REPO_ROOT"
  node scripts/set-branding.mjs "$BRAND"
  rm -rf "${TMPDIR:-/tmp}"/metro-* "${TMPDIR:-/tmp}"/haste-map-* .expo/cache

  echo "==> [2/4] Obteniendo TrustedPublicKeys desde $VPS_HOST..."
  local KEYS_JSON
  KEYS_JSON="$(ssh -n "$VPS_HOST" "python3 -c 'import json; d=json.load(open(\"$SETTINGS_REMOTE\")); print(json.dumps(d[\"Licensing\"][\"TrustedPublicKeys\"]))'")"

  echo "==> [3/4] Compilando AAB + APK release con R8 (minify + shrinkResources)..."
  (
    set -a
    # shellcheck disable=SC1090
    source "$KS_ENV"
    set +a

    export EXPO_PUBLIC_API_URL="$API_URL"
    export EXPO_PUBLIC_PASSWORD_PEPPER="$PEPPER"
    export EXPO_PUBLIC_LICENSE_ENFORCEMENT="true"
    export EXPO_PUBLIC_LICENSE_KEYS_JSON="$KEYS_JSON"

    cd "$REPO_ROOT/android"
    ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:bundleRelease :app:assembleRelease \
      -PNOVA_APP_ID="$APP_ID" \
      -PNOVA_VERSION_CODE="$VERSION_CODE" \
      -PNOVA_VERSION_NAME="$VERSION_NAME" \
      --no-daemon
  )

  local REL_DIR="$REPO_ROOT/store-assets/releases/${APP_SLUG}/${VERSION_NAME}-vc${VERSION_CODE}-${COMMIT_SHORT}"
  mkdir -p "$REL_DIR"

  local AAB_NAME="${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}.aab"
  local APK_NAME="${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}.apk"
  local MAP_NAME="${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}-mapping.txt"

  cp "$REPO_ROOT/android/app/build/outputs/bundle/release/app-release.aab" "$REL_DIR/$AAB_NAME"
  cp "$REPO_ROOT/android/app/build/outputs/apk/release/app-release.apk" "$REL_DIR/$APK_NAME"
  cp "$REPO_ROOT/android/app/build/outputs/mapping/release/mapping.txt" "$REL_DIR/mapping.txt"

  cp "$REL_DIR/$AAB_NAME" "$AAB_DIR/$AAB_NAME"
  cp "$REL_DIR/mapping.txt" "$AAB_DIR/$MAP_NAME"
  cp "$REL_DIR/$APK_NAME" "$APK_DIR/$APK_NAME"

  echo "==> [4/4] Verificando proguard.map, SHA-256 y bundletool..."
  if ! unzip -l "$AAB_DIR/$AAB_NAME" | grep -q "BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map"; then
    echo "ERROR: $AAB_NAME no contiene proguard.map embebido." >&2
    exit 1
  fi
  if command -v bundletool >/dev/null 2>&1; then
    bundletool validate --bundle="$AAB_DIR/$AAB_NAME"
    local MANIFEST_DUMP
    MANIFEST_DUMP="$(bundletool dump manifest --bundle="$AAB_DIR/$AAB_NAME")"
    if echo "$MANIFEST_DUMP" | grep -q "SYSTEM_ALERT_WINDOW"; then
      echo "ERROR: $AAB_NAME aún declara SYSTEM_ALERT_WINDOW en el manifiesto mergeado." >&2
      exit 1
    fi
    if echo "$MANIFEST_DUMP" | grep -q 'android:allowBackup="true"'; then
      echo "ERROR: $AAB_NAME aún declara android:allowBackup=\"true\"." >&2
      exit 1
    fi
  elif [[ -n "${BUNDLETOOL_JAR:-}" && -f "$BUNDLETOOL_JAR" ]]; then
    java -jar "$BUNDLETOOL_JAR" validate --bundle="$AAB_DIR/$AAB_NAME"
    local MANIFEST_DUMP
    MANIFEST_DUMP="$(java -jar "$BUNDLETOOL_JAR" dump manifest --bundle="$AAB_DIR/$AAB_NAME")"
    if echo "$MANIFEST_DUMP" | grep -q "SYSTEM_ALERT_WINDOW"; then
      echo "ERROR: $AAB_NAME aún declara SYSTEM_ALERT_WINDOW en el manifiesto mergeado." >&2
      exit 1
    fi
    if echo "$MANIFEST_DUMP" | grep -q 'android:allowBackup="true"'; then
      echo "ERROR: $AAB_NAME aún declara android:allowBackup=\"true\"." >&2
      exit 1
    fi
  fi

  (
    cd "$REL_DIR"
    shasum -a 256 "$AAB_NAME" "$APK_NAME" "mapping.txt" > SHA256SUMS.txt
    cat SHA256SUMS.txt
  )
  ls -lh "$AAB_DIR/$AAB_NAME" "$APK_DIR/$APK_NAME" "$AAB_DIR/$MAP_NAME"
}

if [ "$TARGET" = "all" ]; then
  build_one "nova"
  build_one "avofruit"
else
  build_one "$TARGET"
fi

cd "$REPO_ROOT"
node scripts/set-branding.mjs nova
echo "==> Release Android v${VERSION_NAME} (vc${VERSION_CODE}) completado."
