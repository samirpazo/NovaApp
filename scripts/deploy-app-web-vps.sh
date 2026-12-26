#!/usr/bin/env bash
# ==============================================================================
# deploy-app-web-vps.sh — Exporta NovaApp/AvoPrime App Web y actualiza APK en VPS
# ==============================================================================
# Uso:
#   npm run deploy:web:vps -- <nova|avofruit|all> [versionName] [versionCode]
#   bash scripts/deploy-app-web-vps.sh all 1.0.4 5
#
# Si se omiten versionName/versionCode, sube el APK más reciente encontrado en
# store-assets/apk/<slug>-*.apk (si existe).
# ==============================================================================
set -eu

TARGET="${1:-}"
VERSION_NAME="${2:-}"
VERSION_CODE="${3:-}"

if [[ "$TARGET" != "nova" && "$TARGET" != "avofruit" && "$TARGET" != "all" ]]; then
  echo "Uso: bash scripts/deploy-app-web-vps.sh <nova|avofruit|all> [versionName] [versionCode]" >&2
  echo "Ejemplo: npm run deploy:web:vps -- all 1.0.4 5" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

VPS_HOST="${VPS_HOST:-root@169.58.36.168}"
PEPPER="${EXPO_PUBLIC_PASSWORD_PEPPER:-bc847308a05efc5916ab62e806665f402290da4c56f46aeb}"

trap 'node "$REPO_ROOT/scripts/set-branding.mjs" nova >/dev/null 2>&1 || true; rm -rf "$REPO_ROOT/dist"' EXIT

deploy_one() {
  local BRAND="$1"
  local APP_SLUG API_URL APK_URL SETTINGS_REMOTE REMOTE_DIR DOWNLOAD_DIR APK_FILE CONTAINER IMAGE PORT

  if [ "$BRAND" = "nova" ]; then
    APP_SLUG="nova-app"
    API_URL="https://api.novacoreperu.com"
    APK_URL="/downloads/novaapp.apk"
    SETTINGS_REMOTE="/opt/nova/nova-api.appsettings.json"
    REMOTE_DIR="/opt/nova/prebuilt-novaapp"
    DOWNLOAD_DIR="/opt/nova/novaapp-downloads"
    APK_FILE="novaapp.apk"
    CONTAINER="novaapp-web"
    IMAGE="localhost/novaapp-web:latest"
    PORT="3006"
  else
    APP_SLUG="avoprime-app"
    API_URL="https://api.avoprime.net"
    APK_URL="/downloads/avoprime.apk"
    SETTINGS_REMOTE="/opt/nova/avoprime-api.appsettings.json"
    REMOTE_DIR="/opt/nova/prebuilt-avoprime-app"
    DOWNLOAD_DIR="/opt/nova/avoprime-downloads"
    APK_FILE="avoprime.apk"
    CONTAINER="avoprime-app-web"
    IMAGE="localhost/avoprime-app-web:latest"
    PORT="3008"
  fi

  echo "============================================================"
  echo "==> [1/4] Exportando Web estático para '$BRAND' ($API_URL)"
  echo "============================================================"
  cd "$REPO_ROOT"
  node scripts/set-branding.mjs "$BRAND"
  rm -rf dist "${TMPDIR:-/tmp}"/metro-* "${TMPDIR:-/tmp}"/haste-map-* .expo/cache

  local KEYS_JSON
  KEYS_JSON="$(ssh -n "$VPS_HOST" "python3 -c 'import json; d=json.load(open(\"$SETTINGS_REMOTE\")); print(json.dumps(d[\"Licensing\"][\"TrustedPublicKeys\"]))'")"

  EXPO_PUBLIC_API_URL="$API_URL" \
  EXPO_PUBLIC_PASSWORD_PEPPER="$PEPPER" \
  EXPO_PUBLIC_ANDROID_APK_URL="$APK_URL" \
  EXPO_PUBLIC_LICENSE_ENFORCEMENT="true" \
  EXPO_PUBLIC_LICENSE_KEYS_JSON="$KEYS_JSON" \
  npx expo export --platform web --output-dir dist

  echo "==> [2/4] Subiendo dist/ a $VPS_HOST:$REMOTE_DIR/dist/..."
  rsync -az --delete dist/ "$VPS_HOST:$REMOTE_DIR/dist/"

  local LOCAL_APK=""
  if [[ -n "$VERSION_NAME" && -n "$VERSION_CODE" ]]; then
    LOCAL_APK="$REPO_ROOT/store-assets/apk/${APP_SLUG}-${VERSION_NAME}-vc${VERSION_CODE}.apk"
  else
    LOCAL_APK="$(ls -t "$REPO_ROOT/store-assets/apk/${APP_SLUG}"-*.apk 2>/dev/null | head -n 1 || true)"
  fi

  if [[ -n "$LOCAL_APK" && -f "$LOCAL_APK" ]]; then
    echo "==> [3/4] Subiendo APK $(basename "$LOCAL_APK") -> $DOWNLOAD_DIR/$APK_FILE..."
    rsync -az "$LOCAL_APK" "$VPS_HOST:$DOWNLOAD_DIR/$APK_FILE"
  else
    echo "==> [3/4] Aviso: no se encontró APK local en store-assets/apk/, se conserva el APK existente en VPS."
  fi

  echo "==> [4/4] Reconstruyendo y reiniciando $CONTAINER ($PORT)..."
  ssh -n "$VPS_HOST" "
    set -e
    NET=\"\$(podman inspect nova-postgres --format '{{range \$k, \$v := .NetworkSettings.Networks}}{{\$k}}{{end}}')\"
    [ -f '$DOWNLOAD_DIR/$APK_FILE' ] && chmod 644 '$DOWNLOAD_DIR/$APK_FILE'
    cd '$REMOTE_DIR'
    podman build -f Dockerfile.static -t '$IMAGE' .
    podman rm -f '$CONTAINER' || true
    podman run -d --name '$CONTAINER' --restart unless-stopped \
      --network \"\$NET\" \
      -p '127.0.0.1:${PORT}:80' \
      -v '${DOWNLOAD_DIR}:/usr/share/nginx/html/downloads:ro' \
      '$IMAGE'
  "
}

if [ "$TARGET" = "all" ]; then
  deploy_one "nova"
  deploy_one "avofruit"
else
  deploy_one "$TARGET"
fi

echo "==> Despliegue Web + APK completado."
