# Branding por Instalación (`NovaApp`)

`NovaApp` soporta múltiples instalaciones/clientes desde un único código fuente mediante presets en `src/config/presets/`.

## Cambio rápido de branding

```bash
# Cambiar a Nova (novacoreperu.com)
npm run branding:nova

# Cambiar a AvoPrime (avoprime.net)
npm run branding:avofruit
```

Ambos comandos ejecutan `scripts/set-branding.mjs` y actualizan en un solo paso:
1. **`src/config/installation.json`**: copia el preset elegido (`src/config/presets/<preset>.json`), lo que controla nombre, `appName`, RUC, URL base, color primario, `BrandLockup`, `login` y título de pestañas en web.
2. **`public/`**: sincroniza los assets estáticos web (`favicon.svg`, y en AvoPrime `favicon.ico`, `apple-touch-icon.png`, `og-image.png`) desde `src/config/public-presets/<preset>/`.
3. **`app.json`**: actualiza `expo.name`, `expo.slug`, `expo.scheme`, `android.adaptiveIcon.backgroundColor`, `expo-splash-screen.backgroundColor` y el mensaje de permiso de ubicación.

## Export web por cliente

Después de aplicar el branding correspondiente, exportar la salida estática `dist/` con las variables del entorno destino:

```bash
# Ejemplo AvoPrime (app.avoprime.net)
npm run branding:avofruit
EXPO_PUBLIC_API_URL=https://api.avoprime.net \
EXPO_PUBLIC_PASSWORD_PEPPER=<PEPPER_PUBLICO> \
EXPO_PUBLIC_LICENSE_ENFORCEMENT=true \
EXPO_PUBLIC_LICENSE_KEYS_JSON='<JSON_CLAVE_PUBLICA>' \
npx expo export -p web --clear

# Ejemplo Nova (app.novacoreperu.com)
npm run branding:nova
EXPO_PUBLIC_API_URL=https://api.novacoreperu.com \
EXPO_PUBLIC_PASSWORD_PEPPER=<PEPPER_PUBLICO> \
EXPO_PUBLIC_LICENSE_ENFORCEMENT=true \
EXPO_PUBLIC_LICENSE_KEYS_JSON='<JSON_CLAVE_PUBLICA>' \
npx expo export -p web --clear
```

## Agregar un nuevo cliente

1. Crear `src/config/presets/<cliente>.json` tomando como base `avofruit.json` o `nova.json`.
2. Agregar los logos en `assets/images/` y su carpeta de favicons/OG en `src/config/public-presets/<cliente>/`.
3. Registrar el alias en `scripts/set-branding.mjs` y agregar `"branding:<cliente>"` en `package.json`.
