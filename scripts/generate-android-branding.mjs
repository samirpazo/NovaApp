#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const presetArg = process.argv[2]?.trim().toLowerCase();
const ALIASES = { nova: 'nova', avofruit: 'avofruit', avoprime: 'avofruit' };
const presetName = ALIASES[presetArg];

if (!presetName) {
  console.error('Uso: node scripts/generate-android-branding.mjs <nova|avofruit>');
  process.exit(1);
}

const androidResDir = join(rootDir, 'android/app/src/main/res');
if (!existsSync(androidResDir)) {
  console.log('Sin carpeta android/app/src/main/res; se omite branding nativo Android.');
  process.exit(0);
}

const presetPath = join(rootDir, 'src/config/presets', `${presetName}.json`);
const preset = JSON.parse(readFileSync(presetPath, 'utf8'));

const BRAND_CONFIG = {
  nova: {
    svgPath: join(rootDir, 'assets/images/logo-nova.svg'),
    bgHex: preset.primaryColor || '#002aff',
    colorPrimaryHex: preset.primaryColor || '#002aff',
    tintWhite: true,
    fgScale: 0.56,
    splashScale: 0.54,
  },
  avofruit: {
    svgPath: join(rootDir, 'assets/images/avoprime_isotipo_oscuro.svg'),
    bgHex: '#FFFFFF',
    colorPrimaryHex: preset.primaryColor || '#073E1E',
    tintWhite: false,
    fgScale: 0.64,
    splashScale: 0.58,
  },
};

const cfg = BRAND_CONFIG[presetName];
if (!existsSync(cfg.svgPath)) {
  console.error(`No se encontró el SVG de marca: ${cfg.svgPath}`);
  process.exit(1);
}

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

// 1. Update strings.xml & colors.xml
const stringsXmlPath = join(androidResDir, 'values/strings.xml');
const colorsXmlPath = join(androidResDir, 'values/colors.xml');
const appName = preset.appName || preset.name;
const bgUpper = cfg.bgHex.toUpperCase();
const primaryUpper = cfg.colorPrimaryHex.toUpperCase();

writeFileSync(
  stringsXmlPath,
  `<resources>
  <string name="app_name">${escapeXml(appName)}</string>
  <string name="expo_system_ui_user_interface_style" translatable="false">automatic</string>
  <string name="expo_splash_screen_resize_mode" translatable="false">contain</string>
</resources>
`,
  'utf8',
);

writeFileSync(
  colorsXmlPath,
  `<resources>
  <color name="splashscreen_background">${bgUpper}</color>
  <color name="iconBackground">${bgUpper}</color>
  <color name="colorPrimary">${primaryUpper}</color>
</resources>
`,
  'utf8',
);

// 2. Rasterize SVG to 1024x1024 transparent PNG via Playwright
const require = createRequire(import.meta.url);
let playwright;
const candidatePaths = [
  'playwright',
  'playwright-core',
  resolve(rootDir, '../Nova/nova-web/node_modules/playwright'),
  resolve(rootDir, '../Nova/nova-web/node_modules/playwright-core'),
];
for (const candidate of candidatePaths) {
  try {
    playwright = require(candidate);
    break;
  } catch {
    // try next
  }
}

if (!playwright) {
  console.error('No se encontró Playwright para rasterizar el SVG.');
  process.exit(1);
}

const rawPng = `/tmp/novaapp-brand-${presetName}-raw.png`;
const svgContent = readFileSync(cfg.svgPath, 'utf8');

const browser = await playwright.chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  const html = `<!doctype html><html><head><style>
    html, body { margin: 0; padding: 0; width: 1024px; height: 1024px; background: transparent; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    svg { width: 920px; height: 920px; display: block; }
  </style></head><body>${svgContent}</body></html>`;
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: rawPng, omitBackground: true, fullPage: false });
} finally {
  await browser.close();
}

// 3. Generate all Android mipmaps & splashscreen drawables via Python PIL
const pyScript = `
import sys
from pathlib import Path
from PIL import Image, ImageDraw

raw_png, res_dir, bg_hex, tint_white_s, fg_scale_s, splash_scale_s = sys.argv[1:]
res = Path(res_dir)
tint_white = tint_white_s == "1"
fg_scale = float(fg_scale_s)
splash_scale = float(splash_scale_s)

def hex_to_rgba(h):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)

bg_rgba = hex_to_rgba(bg_hex)
im = Image.open(raw_png).convert("RGBA")
bbox = im.getbbox()
if not bbox:
    raise RuntimeError("SVG renderizado vacío")
logo = im.crop(bbox)

if tint_white:
    alpha = logo.split()[3]
    white = Image.new("RGBA", logo.size, (255, 255, 255, 255))
    white.putalpha(alpha)
    logo = white

def fit_centered(src, canvas_size, scale, background=(0, 0, 0, 0)):
    canvas = Image.new("RGBA", (canvas_size, canvas_size), background)
    target = int(round(canvas_size * scale))
    w, h = src.size
    ratio = min(target / w, target / h)
    nw, nh = max(1, int(round(w * ratio))), max(1, int(round(h * ratio)))
    resized = src.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (canvas_size - nw) // 2
    oy = (canvas_size - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas

def make_mono(src, canvas_size, scale):
    fg = fit_centered(src, canvas_size, scale, (0, 0, 0, 0))
    alpha = fg.split()[3]
    mono = Image.new("RGBA", fg.size, (255, 255, 255, 255))
    mono.putalpha(alpha)
    return mono

def make_round(src, canvas_size, scale, bg):
    sq = fit_centered(src, canvas_size, scale, bg)
    mask = Image.new("L", (canvas_size, canvas_size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, canvas_size - 1, canvas_size - 1), fill=255)
    out = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    out.paste(sq, (0, 0), mask)
    return out

densities = {
    "mdpi":    (48, 108, 288),
    "hdpi":    (72, 162, 432),
    "xhdpi":   (96, 216, 576),
    "xxhdpi":  (144, 324, 864),
    "xxxhdpi": (192, 432, 1152),
}

for density, (icon_sz, adaptive_sz, splash_sz) in densities.items():
    m_dir = res / f"mipmap-{density}"
    d_dir = res / f"drawable-{density}"
    m_dir.mkdir(parents=True, exist_ok=True)
    d_dir.mkdir(parents=True, exist_ok=True)

    fit_centered(logo, icon_sz, 0.72, bg_rgba).save(m_dir / "ic_launcher.webp", "WEBP", quality=92)
    make_round(logo, icon_sz, 0.68, bg_rgba).save(m_dir / "ic_launcher_round.webp", "WEBP", quality=92)
    fit_centered(logo, adaptive_sz, fg_scale, (0, 0, 0, 0)).save(m_dir / "ic_launcher_foreground.webp", "WEBP", quality=92)
    Image.new("RGBA", (adaptive_sz, adaptive_sz), bg_rgba).save(m_dir / "ic_launcher_background.webp", "WEBP", quality=92)
    make_mono(logo, adaptive_sz, fg_scale).save(m_dir / "ic_launcher_monochrome.webp", "WEBP", quality=92)
    fit_centered(logo, splash_sz, splash_scale, (0, 0, 0, 0)).save(d_dir / "splashscreen_logo.png", "PNG")

print(f"OK Android branding generado: {bg_hex} ({tint_white})")
`;

execFileSync(
  'python3',
  ['-c', pyScript, rawPng, androidResDir, bgUpper, cfg.tintWhite ? '1' : '0', String(cfg.fgScale), String(cfg.splashScale)],
  { stdio: 'inherit' },
);
console.log(`Android strings/colors/mipmaps/splash actualizados para: ${appName} (${bgUpper})`);
