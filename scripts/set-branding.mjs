#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const presetName = process.argv[2]?.trim().toLowerCase();
const ALIASES = {
  nova: 'nova',
  avofruit: 'avofruit',
  avoprime: 'avofruit',
};

const resolvedPreset = ALIASES[presetName];
if (!resolvedPreset) {
  console.error('Uso: node scripts/set-branding.mjs <nova|avofruit>');
  process.exit(1);
}

const presetPath = join(rootDir, 'src/config/presets', `${resolvedPreset}.json`);
const installationPath = join(rootDir, 'src/config/installation.json');
const publicPresetDir = join(rootDir, 'src/config/public-presets', resolvedPreset);
const publicDir = join(rootDir, 'public');
const appJsonPath = join(rootDir, 'app.json');

if (!existsSync(presetPath)) {
  console.error(`No existe el preset: ${presetPath}`);
  process.exit(1);
}

const preset = JSON.parse(readFileSync(presetPath, 'utf8'));
writeFileSync(installationPath, JSON.stringify(preset, null, 2) + '\n', 'utf8');

if (existsSync(publicPresetDir)) {
  rmSync(publicDir, { recursive: true, force: true });
  mkdirSync(publicDir, { recursive: true });
  cpSync(publicPresetDir, publicDir, { recursive: true });
} else {
  mkdirSync(publicDir, { recursive: true });
}

// Generar manifest.webmanifest para modo PWA standalone (iOS/Android)
const manifest = {
  id: '/',
  name: preset.appName || preset.name,
  short_name: preset.appName || preset.name,
  description: 'App de campo para visitas técnicas y operaciones agrícolas.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'portrait',
  background_color: preset.primaryColor || '#073E1E',
  theme_color: preset.primaryColor || '#073E1E',
  icons: [
    ...(existsSync(join(publicDir, 'apple-touch-icon.png'))
      ? [{ src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any maskable' }]
      : []),
    ...(existsSync(join(publicDir, 'favicon.svg'))
      ? [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }]
      : []),
  ],
};
writeFileSync(join(publicDir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

if (existsSync(appJsonPath)) {
  const appJson = JSON.parse(readFileSync(appJsonPath, 'utf8'));
  const expo = appJson.expo ?? {};
  const slugBase = resolvedPreset === 'avofruit' ? 'avoprime-app' : 'nova-app';
  const scheme = resolvedPreset === 'avofruit' ? 'avoprimeapp' : 'novaapp';
  const androidPackage = resolvedPreset === 'avofruit' ? 'com.novacoreperu.avoprimeapp' : 'com.novacoreperu.novaapp';

  expo.name = preset.appName || preset.name;
  expo.slug = slugBase;
  expo.scheme = scheme;
  if (expo.android) {
    expo.android.package = androidPackage;
  }

  if (expo.android?.adaptiveIcon) {
    expo.android.adaptiveIcon.backgroundColor = preset.primaryColor;
  }

  if (Array.isArray(expo.plugins)) {
    expo.plugins = expo.plugins.map((plugin) => {
      if (Array.isArray(plugin) && plugin[0] === 'expo-splash-screen' && plugin[1]) {
        return [
          'expo-splash-screen',
          { ...plugin[1], backgroundColor: preset.primaryColor },
        ];
      }
      if (Array.isArray(plugin) && plugin[0] === 'expo-location' && plugin[1]) {
        return [
          'expo-location',
          {
            ...plugin[1],
            locationWhenInUsePermission: `${preset.name} usa tu ubicación para registrar dónde realizas la visita técnica.`,
          },
        ];
      }
      return plugin;
    });
  }

  appJson.expo = expo;
  writeFileSync(appJsonPath, JSON.stringify(appJson, null, 2) + '\n', 'utf8');
}

console.log(`Branding aplicado: ${resolvedPreset} (${preset.appName})`);

const androidBrandingScript = join(__dirname, 'generate-android-branding.mjs');
if (existsSync(join(rootDir, 'android/app/src/main/res')) && existsSync(androidBrandingScript)) {
  try {
    execFileSync(process.execPath, [androidBrandingScript, resolvedPreset], { stdio: 'inherit' });
  } catch (err) {
    console.warn(`AVISO: No se pudieron regenerar los iconos/splash nativos de Android: ${err.message}`);
  }
}
