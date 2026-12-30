#!/usr/bin/env node
/**
 * Generador V2 de recursos gráficos oficiales de Google Play para:
 *  - Nova App (branding nova)
 *  - AvoPrime App (branding avofruit)
 *  - Perfil de desarrollador NovaCore Digital Perú
 *
 * Usa:
 *  - Íconos 512x512 en fondo blanco limpio (PNG 32-bit RGBA)
 *  - Portadas de alto impacto con ilustraciones hero + logos vectoriales oficiales
 *  - Pantallas REALES capturadas de la app montadas en mockups realistas de celular y tablet
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outRoot = join(rootDir, 'store-assets', 'google-play');
const assetsDir = join(rootDir, 'assets', 'images');
const brainDir = '/Users/edinson/.gemini/antigravity/brain/69528dbb-3f8d-4be6-9cfe-4b841290b811';
const rawScreensRoot = join(brainDir, 'scratch', 'raw-screens');

const require = createRequire(import.meta.url);
const { chromium } = require(join(rootDir, 'node_modules', '@playwright/test'));

function fileDataUri(absPath, mime) {
  const buf = readFileSync(absPath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const LOGOS = {
  novaWhite: fileDataUri(join(assetsDir, 'logo-nova_b.svg'), 'image/svg+xml'),
  novaColor: fileDataUri(join(assetsDir, 'logo-nova.svg'), 'image/svg+xml'),
  avoIsoDark: fileDataUri(join(assetsDir, 'avoprime_isotipo_oscuro.svg'), 'image/svg+xml'),
  avoIsoLight: fileDataUri(join(assetsDir, 'avoprime_isotipo_claro.svg'), 'image/svg+xml'),
  avoWordDark: fileDataUri(join(assetsDir, 'avoprime_letras_oscuro.svg'), 'image/svg+xml'),
  avoWordLight: fileDataUri(join(assetsDir, 'avoprime_letras_claro.svg'), 'image/svg+xml'),
};

const HERO_BGS = {
  nova: fileDataUri(join(brainDir, 'nova_play_feature_graphic_1798226378314.jpg'), 'image/jpeg'),
  avofruit: fileDataUri(join(brainDir, 'avoprime_feature_graphic_bg_v2_1798226453249.jpg'), 'image/jpeg'),
  devCover: fileDataUri(join(brainDir, 'novacore_play_developer_cover_1798226382387.jpg'), 'image/jpeg'),
};

const BRANDS = {
  nova: {
    dir: 'nova-app',
    appName: 'Nova App',
    primary: '#002aff',
    primaryDark: '#001a9e',
    primaryDeep: '#050d2b',
    accent: '#2563eb',
    glow: 'rgba(59, 130, 246, 0.35)',
    bannerHeadline: 'Operación en campo<br/>sin interrupciones',
    bannerSub: 'Visitas técnicas GPS, traslados y sincronización offline-first',
    scrim: 'linear-gradient(90deg, rgba(4,12,44,0.92) 0%, rgba(4,18,68,0.82) 52%, rgba(4,18,68,0.20) 76%, rgba(4,18,68,0.0) 100%)',
    renderLockup(height = 76, onDark = true) {
      return `
        <div style="display:flex;align-items:center;gap:${Math.round(height * 0.22)}px;">
          <img src="${onDark ? LOGOS.novaWhite : LOGOS.novaColor}" style="height:${height}px;width:auto;display:block;" />
          <span style="font-size:${Math.round(height * 0.68)}px;font-weight:800;letter-spacing:-0.03em;color:${onDark ? '#ffffff' : '#0f172a'};line-height:1;">Nova<span style="font-weight:400;opacity:0.9;">App</span></span>
        </div>`;
    },
  },
  avofruit: {
    dir: 'avoprime-app',
    appName: 'AvoPrime App',
    primary: '#073E1E',
    primaryDark: '#052e16',
    primaryDeep: '#02170b',
    accent: '#15803d',
    glow: 'rgba(34, 197, 94, 0.28)',
    bannerHeadline: 'Productividad agrícola<br/>sin interrupciones',
    bannerSub: 'Visitas técnicas, traslados de fruta y sincronización offline',
    scrim: 'linear-gradient(90deg, rgba(3,28,13,0.90) 0%, rgba(5,40,19,0.78) 52%, rgba(5,40,19,0.18) 76%, rgba(5,40,19,0.0) 100%)',
    renderLockup(height = 84, onDark = true) {
      const isoW = Math.round((300 / 217) * height);
      const wordH = Math.round((125 / 217) * height);
      const overlap = Math.round((39 / 217) * height);
      return `
        <div style="display:flex;align-items:center;">
          <img src="${onDark ? LOGOS.avoIsoDark : LOGOS.avoIsoLight}" style="height:${height}px;width:${isoW}px;display:block;position:relative;z-index:2;" />
          <img src="${onDark ? LOGOS.avoWordDark : LOGOS.avoWordLight}" style="height:${wordH}px;width:auto;display:block;margin-left:-${overlap}px;margin-top:${Math.round(height * 0.14)}px;position:relative;z-index:1;" />
        </div>`;
    },
  },
};

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Poppins', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
`;

function wrapHtml(bodyHtml) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"/><style>${BASE_CSS}</style></head><body>${bodyHtml}</body></html>`;
}

// ---------------------------------------------------------------------------
// 1. ICONS (512x512, CLEAN WHITE BACKGROUND, FULL SQUARE, NO SHADOW/ROUNDING)
// ---------------------------------------------------------------------------
function htmlAppIcon(brandKey) {
  const isAvo = brandKey === 'avofruit';
  const mark = isAvo
    ? `<img src="${LOGOS.avoIsoLight}" style="width:358px;height:auto;display:block;" />`
    : `<img src="${LOGOS.novaColor}" style="width:342px;height:auto;display:block;" />`;

  return wrapHtml(`
    <div style="
      width:512px;height:512px;
      background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f8fafc 100%);
      display:flex;align-items:center;justify-content:center;
    ">
      ${mark}
    </div>
  `);
}

function htmlDeveloperLogo() {
  return wrapHtml(`
    <div style="
      width:512px;height:512px;
      background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f8fafc 100%);
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;
    ">
      <img src="${LOGOS.novaColor}" style="width:288px;height:auto;display:block;" />
      <div style="color:#06113c;font-size:36px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;">
        NOVACORE
      </div>
    </div>
  `);
}

// ---------------------------------------------------------------------------
// 2. HIGH-IMPACT FEATURE GRAPHICS (1024x500, RGB NO ALPHA)
// ---------------------------------------------------------------------------
function htmlFeatureGraphic(brandKey) {
  const b = BRANDS[brandKey];
  const bg = HERO_BGS[brandKey];
  return wrapHtml(`
    <div style="width:1024px;height:500px;position:relative;overflow:hidden;background:${b.primaryDeep};">
      <img src="${bg}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 22%;" />
      <div style="position:absolute;inset:0;background:${b.scrim};"></div>
      <div style="
        position:relative;z-index:2;height:100%;width:615px;
        padding:48px 24px 48px 118px;
        display:flex;flex-direction:column;justify-content:center;gap:15px;
      ">
        <div style="filter:drop-shadow(0 6px 18px rgba(0,0,0,0.35));">
          ${b.renderLockup(64, true)}
        </div>
        <div style="color:#ffffff;font-size:33px;font-weight:800;line-height:1.12;letter-spacing:-0.025em;text-shadow:0 4px 18px rgba(0,0,0,0.45);">
          ${b.bannerHeadline}
        </div>
        <div style="color:rgba(255,255,255,0.92);font-size:14.5px;font-weight:500;line-height:1.38;max-width:420px;text-shadow:0 2px 10px rgba(0,0,0,0.45);">
          ${b.bannerSub}
        </div>
        <div style="display:flex;gap:8px;margin-top:2px;">
          <span style="padding:6px 14px;border-radius:999px;background:rgba(255,255,255,0.18);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.32);color:#fff;font-size:12px;font-weight:700;">Visitas Técnicas GPS</span>
          <span style="padding:6px 14px;border-radius:999px;background:rgba(255,255,255,0.18);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.32);color:#fff;font-size:12px;font-weight:700;">100% Offline-First</span>
        </div>
      </div>
    </div>
  `);
}

// ---------------------------------------------------------------------------
// 3. HIGH-IMPACT DEVELOPER COVER (4096x2304, rendered @2x from 2048x1152)
// ---------------------------------------------------------------------------
function htmlDeveloperCover() {
  return wrapHtml(`
    <div style="width:2048px;height:1152px;position:relative;overflow:hidden;background:#050d2b;">
      <img src="${HERO_BGS.devCover}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" />
      <div style="position:absolute;inset:0;background:radial-gradient(ellipse at center, rgba(4,12,44,0.78) 0%, rgba(4,12,44,0.46) 58%, rgba(4,12,44,0.22) 100%);"></div>
      <div style="
        position:relative;z-index:2;height:100%;width:100%;
        display:flex;flex-direction:column;align-items:center;justify-content:center;
        text-align:center;padding:120px 200px;gap:30px;
      ">
        <div style="display:flex;align-items:center;gap:34px;filter:drop-shadow(0 12px 30px rgba(0,0,0,0.45));">
          <img src="${LOGOS.novaWhite}" style="height:152px;width:auto;" />
          <div style="text-align:left;">
            <div style="color:#ffffff;font-size:88px;font-weight:800;letter-spacing:-0.03em;line-height:1;">NovaCore</div>
            <div style="color:#93c5fd;font-size:28px;font-weight:700;letter-spacing:0.24em;text-transform:uppercase;margin-top:8px;">DIGITAL PERÚ</div>
          </div>
        </div>
        <div style="color:#ffffff;font-size:48px;font-weight:700;line-height:1.22;max-width:1320px;text-shadow:0 6px 24px rgba(0,0,0,0.5);">
          Software empresarial y aplicaciones móviles offline-first para agroindustria y operaciones
        </div>
        <div style="display:flex;gap:18px;margin-top:8px;">
          <span style="padding:14px 32px;border-radius:999px;background:rgba(255,255,255,0.16);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.32);color:#fff;font-size:24px;font-weight:700;">Nova ERP</span>
          <span style="padding:14px 32px;border-radius:999px;background:rgba(255,255,255,0.16);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.32);color:#fff;font-size:24px;font-weight:700;">Nova App</span>
          <span style="padding:14px 32px;border-radius:999px;background:rgba(255,255,255,0.16);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.32);color:#fff;font-size:24px;font-weight:700;">Nova Connect</span>
          <span style="padding:14px 32px;border-radius:999px;background:rgba(37,99,235,0.85);border:1px solid rgba(147,197,253,0.55);color:#fff;font-size:24px;font-weight:700;">novacoreperu.com</span>
        </div>
      </div>
    </div>
  `);
}

// ---------------------------------------------------------------------------
// 4. REALISTIC SMARTPHONE MOCKUP (1080x1920, real captured screenshot)
// ---------------------------------------------------------------------------
function htmlRealisticPhone(brandKey, headline, subline, screenDataUri, statusBarBg, bottomBarBg) {
  const b = BRANDS[brandKey];
  const barBg = statusBarBg || b.primary;
  const footBg = bottomBarBg || '#ffffff';
  const indicatorColor = footBg === '#ffffff' ? '#cbd5e1' : 'rgba(255,255,255,0.38)';
  return wrapHtml(`
    <div style="
      width:1080px;height:1920px;
      background:
        radial-gradient(circle at 82% 16%, ${b.glow} 0%, transparent 45%),
        radial-gradient(circle at 18% 82%, rgba(255,255,255,0.10) 0%, transparent 45%),
        linear-gradient(165deg, ${b.primary} 0%, ${b.primaryDark} 48%, ${b.primaryDeep} 100%);
      display:flex;flex-direction:column;align-items:center;
      padding:74px 64px 0;position:relative;overflow:hidden;
    ">
      <div style="position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,0.06) 1.5px, transparent 1.5px);background-size:32px 32px;"></div>

      <!-- Header copy -->
      <div style="position:relative;z-index:2;text-align:center;max-width:940px;margin-bottom:42px;">
        <div style="display:inline-flex;align-items:center;gap:10px;padding:9px 22px;border-radius:999px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.28);color:#ffffff;font-size:20px;font-weight:700;letter-spacing:0.02em;margin-bottom:20px;">
          ${b.appName}
        </div>
        <div style="color:#ffffff;font-size:58px;font-weight:800;line-height:1.08;letter-spacing:-0.03em;margin-bottom:14px;text-shadow:0 6px 24px rgba(0,0,0,0.28);">
          ${headline}
        </div>
        <div style="color:rgba(255,255,255,0.88);font-size:26px;font-weight:400;line-height:1.35;">
          ${subline}
        </div>
      </div>

      <!-- Realistic Flagship Smartphone Chassis -->
      <div style="
        position:relative;z-index:2;
        width:684px;height:1506px;
        margin-top: 4px;
      ">
        <!-- Physical side buttons (volume rocker left, power right) -->
        <div style="position:absolute;left:-7px;top:240px;width:7px;height:86px;border-radius:4px 0 0 4px;background:linear-gradient(180deg,#64748b,#334155,#1e293b);box-shadow:-2px 0 4px rgba(0,0,0,0.4);"></div>
        <div style="position:absolute;left:-7px;top:350px;width:7px;height:86px;border-radius:4px 0 0 4px;background:linear-gradient(180deg,#64748b,#334155,#1e293b);box-shadow:-2px 0 4px rgba(0,0,0,0.4);"></div>
        <div style="position:absolute;right:-7px;top:300px;width:7px;height:124px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,#64748b,#334155,#1e293b);box-shadow:2px 0 4px rgba(0,0,0,0.4);"></div>

        <!-- Metallic outer titanium frame -->
        <div style="
          width:100%;height:100%;
          border-radius:84px;
          padding:8px;
          background: linear-gradient(140deg, #94a3b8 0%, #334155 18%, #0f172a 50%, #475569 85%, #94a3b8 100%);
          box-shadow:
            0 44px 90px rgba(0,0,0,0.58),
            0 16px 36px rgba(0,0,0,0.42),
            inset 0 1px 2px rgba(255,255,255,0.45);
        ">
          <!-- Inner glossy black bezel -->
          <div style="
            width:100%;height:100%;
            border-radius:76px;
            padding:16px;
            background:#090d16;
            position:relative;
          ">
            <!-- Top earpiece speaker slit -->
            <div style="position:absolute;top:10px;left:50%;transform:translateX(-50%);width:96px;height:5px;border-radius:99px;background:#1e293b;"></div>

            <!-- Real Screen Glass (with dedicated Android status bar + punch-hole camera ABOVE the screenshot, zero overlap!) -->
            <div style="
              width:100%;height:100%;
              border-radius:62px;
              overflow:hidden;
              background:${barBg};
              position:relative;
              display:flex;flex-direction:column;
              box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08);
            ">
              <!-- Realistic Android Status Bar + centered punch-hole camera -->
              <div style="
                height:52px;flex-shrink:0;
                background:${barBg};
                padding:12px 42px 6px;
                display:flex;align-items:center;justify-content:space-between;
                color:#ffffff;font-size:18px;font-weight:700;
                position:relative;z-index:20;
              ">
                <span>14:05</span>
                <div style="
                  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
                  width:22px;height:22px;border-radius:50%;
                  background:#05070c;border:2px solid #1e293b;
                  display:flex;align-items:center;justify-content:center;
                ">
                  <div style="width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 35%, #60a5fa 0%, #0f172a 65%, #000 100%);"></div>
                </div>
                <span style="font-size:16px;letter-spacing:0.02em;">5G · 100%</span>
              </div>

              <!-- Real captured app screenshot (exact aspect fit so bottom tabs never clip) -->
              <div style="flex:1;overflow:hidden;background:${footBg};">
                <img src="${screenDataUri}" style="width:100%;height:100%;object-fit:fill;display:block;" />
              </div>

              <!-- Bottom Safe Area + Android gesture navigation indicator -->
              <div style="
                height:34px;flex-shrink:0;
                background:${footBg};
                display:flex;align-items:center;justify-content:center;
                position:relative;z-index:20;
              ">
                <div style="width:210px;height:8px;border-radius:999px;background:${indicatorColor};"></div>
              </div>

              <!-- Subtle glass reflection -->
              <div style="
                position:absolute;inset:0;pointer-events:none;z-index:15;
                background:linear-gradient(125deg, rgba(255,255,255,0.06) 0%, transparent 30%, transparent 100%);
              "></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `);
}

// ---------------------------------------------------------------------------
// 5. REALISTIC TABLET MOCKUP (1920x1080, real captured tablet screenshot)
// ---------------------------------------------------------------------------
function htmlRealisticTablet(brandKey, sizeLabel, headline, subline, screenDataUri) {
  const b = BRANDS[brandKey];
  return wrapHtml(`
    <div style="
      width:1920px;height:1080px;
      background:
        radial-gradient(circle at 85% 15%, ${b.glow} 0%, transparent 45%),
        linear-gradient(135deg, ${b.primary} 0%, ${b.primaryDark} 54%, ${b.primaryDeep} 100%);
      display:flex;flex-direction:column;align-items:center;
      padding:38px 72px 0;position:relative;overflow:hidden;
    ">
      <div style="position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,0.055) 1.5px, transparent 1.5px);background-size:32px 32px;"></div>

      <!-- Top promo bar -->
      <div style="position:relative;z-index:2;width:100%;display:flex;justify-content:space-between;align-items:center;margin-bottom:26px;">
        <div>
          <div style="color:#ffffff;font-size:44px;font-weight:800;letter-spacing:-0.025em;line-height:1.1;text-shadow:0 4px 16px rgba(0,0,0,0.3);">${headline}</div>
          <div style="color:rgba(255,255,255,0.88);font-size:21px;margin-top:6px;">${subline}</div>
        </div>
        <div style="display:flex;align-items:center;gap:16px;">
          <span style="padding:8px 18px;border-radius:999px;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.28);color:#fff;font-size:17px;font-weight:700;">${sizeLabel}</span>
          ${b.renderLockup(52, true)}
        </div>
      </div>

      <!-- Realistic Landscape Tablet Hardware -->
      <div style="position:relative;z-index:2;width:1310px;height:912px;">
        <!-- Physical top power/volume buttons -->
        <div style="position:absolute;top:-6px;right:140px;width:64px;height:6px;border-radius:4px 4px 0 0;background:linear-gradient(90deg,#64748b,#334155);"></div>
        <div style="position:absolute;top:-6px;right:224px;width:64px;height:6px;border-radius:4px 4px 0 0;background:linear-gradient(90deg,#64748b,#334155);"></div>

        <!-- Metallic aluminum frame -->
        <div style="
          width:100%;height:100%;
          border-radius:46px;
          padding:8px;
          background: linear-gradient(145deg, #94a3b8 0%, #334155 20%, #0f172a 52%, #475569 84%, #94a3b8 100%);
          box-shadow:
            0 36px 80px rgba(0,0,0,0.55),
            0 14px 32px rgba(0,0,0,0.38),
            inset 0 1px 2px rgba(255,255,255,0.45);
        ">
          <!-- Inner black bezel -->
          <div style="
            width:100%;height:100%;
            border-radius:38px;
            padding:22px;
            background:#090d16;
            position:relative;
          ">
            <!-- Top centered landscape webcam dot -->
            <div style="position:absolute;top:8px;left:50%;transform:translateX(-50%);width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 35%, #3b82f6, #0f172a 70%);border:1px solid #1e293b;"></div>

            <!-- Real Tablet Screen -->
            <div style="
              width:100%;height:100%;
              border-radius:22px;
              overflow:hidden;
              background:#ffffff;
              position:relative;
              box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08);
            ">
              <img src="${screenDataUri}" style="width:100%;height:100%;object-fit:cover;object-position:top center;display:block;" />
              <div style="position:absolute;inset:0;pointer-events:none;background:linear-gradient(125deg, rgba(255,255,255,0.06) 0%, transparent 28%);"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `);
}

async function renderPng(page, html, width, height, outPath) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: outPath, type: 'png', fullPage: false });
}

async function main() {
  const dirs = [
    join(outRoot, 'novacore-developer'),
    join(outRoot, 'nova-app', 'phone'),
    join(outRoot, 'nova-app', 'tablet-7'),
    join(outRoot, 'nova-app', 'tablet-10'),
    join(outRoot, 'avoprime-app', 'phone'),
    join(outRoot, 'avoprime-app', 'tablet-7'),
    join(outRoot, 'avoprime-app', 'tablet-10'),
  ];
  for (const d of dirs) mkdirSync(d, { recursive: true });

  const browser = await chromium.launch();
  const ctx1x = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await ctx1x.newPage();
  const ctx2x = await browser.newContext({ deviceScaleFactor: 2 });
  const page2x = await ctx2x.newPage();

  const bannersOnly = process.argv.includes('--banners-only');
  const iconPaths = [];
  const rgbPaths = [];

  if (!bannersOnly) {
    // 1. Developer Identity
    console.log('==> Generando identidad NovaCore Digital Perú (V2)...');
    const devLogo = join(outRoot, 'novacore-developer', 'logo-corporativo-512x512.png');
    await renderPng(page, htmlDeveloperLogo(), 512, 512, devLogo);
    iconPaths.push(devLogo);

    const devCover = join(outRoot, 'novacore-developer', 'portada-corporativa-4096x2304.png');
    await renderPng(page2x, htmlDeveloperCover(), 2048, 1152, devCover);
    rgbPaths.push(devCover);
  }

  // 2. Per-brand assets
  for (const brandKey of ['nova', 'avofruit']) {
    const b = BRANDS[brandKey];
    const base = join(outRoot, b.dir);
    console.log(`==> Generando ${bannersOnly ? 'portada' : 'recursos V2'} de ${b.appName}...`);

    if (!bannersOnly) {
      // Icon (512x512 RGBA, white background)
      const iconFile = join(base, 'icon-512x512.png');
      await renderPng(page, htmlAppIcon(brandKey), 512, 512, iconFile);
      iconPaths.push(iconFile);
    }

    // Feature Graphic (1024x500 RGB, illustrated hero)
    const bannerFile = join(base, 'feature-graphic-1024x500.png');
    await renderPng(page, htmlFeatureGraphic(brandKey), 1024, 500, bannerFile);
    rgbPaths.push(bannerFile);

    if (bannersOnly) continue;

    // Phone screenshots (6 real screens in realistic flagship smartphone frame)
    const phoneSpecs = [
      ['01-login.png', '01-login.png', 'Acceso seguro en campo', 'Inicia sesión en línea o sin señal con verificación local cifrada', brandKey === 'avofruit' ? '#072213' : '#131d38', brandKey === 'avofruit' ? '#072213' : '#0f172a'],
      ['02-modulos.png', '02-modulos.png', 'Todo tu trabajo organizado', 'Accede rápido a Visitas Técnicas, Traslados y Sincronización', null, '#ffffff'],
      ['03-visitas-tecnicas.png', '03-visitas-tecnicas.png', 'Programación de visitas', 'Filtra pendientes, registradas y actualiza tu lista local al instante', null, '#ffffff'],
      ['04-traslados-guias.png', '04-viajes.png', 'Control de traslados y guías', 'Gestiona rutas, guías, envases, QR y PDF desde el campo', null, '#ffffff'],
      ['05-sincronizacion-offline.png', '05-sincronizacion.png', 'Sincronización offline-first', 'Trabaja sin cobertura y envía tus cambios de forma segura', null, '#ffffff'],
      ['06-perfil-credencial-qr.png', '06-perfil.png', 'Perfil y credencial QR', 'Identificación corporativa y estado de sesión siempre a la mano', null, '#ffffff'],
    ];

    for (const [outName, rawName, headline, subline, barBg, footBg] of phoneSpecs) {
      const rawPath = join(rawScreensRoot, brandKey, 'phone', rawName);
      if (!existsSync(rawPath)) throw new Error(`Falta captura real: ${rawPath}`);
      const uri = fileDataUri(rawPath, 'image/png');
      const p = join(base, 'phone', outName);
      await renderPng(page, htmlRealisticPhone(brandKey, headline, subline, uri, barBg, footBg), 1080, 1920, p);
      rgbPaths.push(p);
    }

    // Tablet 7" & 10" screenshots (4 real tablet screens in realistic landscape tablet hardware)
    const tabletSpecs = [
      ['01-traslados-guias', '04-viajes.png', 'Control de traslados y guías en pantalla amplia', 'Supervisa unidades, conductores, guías y envases en tiempo real'],
      ['02-visitas-tecnicas', '03-visitas-tecnicas.png', 'Programación de visitas técnicas', 'Consulta y filtra tu agenda agrícola completa incluso sin conexión'],
      ['03-sincronizacion', '05-sincronizacion.png', 'Sincronización offline garantizada', 'Envía cambios, revisa detalles técnicos y resuelve conflictos'],
      ['04-modulos', '02-modulos.png', 'Módulos operativos integrados', 'Navegación rápida entre planificación en campo, acopio y traslado'],
    ];

    for (const [slug, rawName, headline, subline] of tabletSpecs) {
      const rawPath = join(rawScreensRoot, brandKey, 'tablet', rawName);
      if (!existsSync(rawPath)) throw new Error(`Falta captura real tablet: ${rawPath}`);
      const uri = fileDataUri(rawPath, 'image/png');

      const p7 = join(base, 'tablet-7', `${slug}-tablet7.png`);
      await renderPng(page, htmlRealisticTablet(brandKey, 'Tablet 7″', headline, subline, uri), 1920, 1080, p7);
      rgbPaths.push(p7);

      const p10 = join(base, 'tablet-10', `${slug}-tablet10.png`);
      await renderPng(page, htmlRealisticTablet(brandKey, 'Tablet 10″', headline, subline, uri), 1920, 1080, p10);
      rgbPaths.push(p10);
    }
  }

  await browser.close();

  // Remove stale old filenames from V1 if present
  const pyScript = `
import json, os, sys
from PIL import Image

data = json.loads(sys.stdin.read())
errors = []

for path in data["icons"]:
    im = Image.open(path).convert("RGBA")
    im.save(path, format="PNG", optimize=True)
    size = os.path.getsize(path)
    if im.size != (512, 512) or im.mode != "RGBA" or size > 1024 * 1024:
        errors.append(f"ICON FAIL {path}: size={im.size} mode={im.mode} bytes={size}")

for path in data["rgb"]:
    im = Image.open(path).convert("RGB")
    clean = Image.new("RGB", im.size)
    clean.paste(im)
    jpg_path = os.path.splitext(path)[0] + ".jpg"
    clean.save(jpg_path, format="JPEG", quality=90, optimize=True, progressive=True, subsampling=0)
    jpg_size = os.path.getsize(jpg_path)
    png_size = os.path.getsize(path)
    if jpg_size < png_size:
        os.remove(path)
        final_path, final_size = jpg_path, jpg_size
    else:
        os.remove(jpg_path)
        clean.save(path, format="PNG", optimize=True, compress_level=9)
        final_path, final_size = path, os.path.getsize(path)
    if final_size > 8 * 1024 * 1024:
        errors.append(f"RGB FAIL {final_path}: size={im.size} bytes={final_size}")

print(f"Validated {len(data['icons'])} icons (32-bit RGBA) and {len(data['rgb'])} banners/screenshots (24-bit RGB, no alpha).")
if errors:
    print("\\n".join(errors), file=sys.stderr)
    sys.exit(1)
`;
  execFileSync('python3', ['-c', pyScript], {
    input: JSON.stringify({ icons: iconPaths, rgb: rgbPaths }),
    stdio: ['pipe', 'inherit', 'inherit'],
  });

  console.log('==> Paquete V2 completado en:', outRoot);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
