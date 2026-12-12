import { createResponseApiSchema } from '@/contracts/api';
import { getForUser, getApiErrorMessage, postForUser } from '@/lib/api';
import { storage } from '@/lib/storage';
import { getActiveIdentityKey } from '@/database';
import { z } from 'zod';
import { create } from 'zustand';

import { installationBranding } from '@/lib/installationBranding';

export const DEFAULT_BRAND_COLOR = installationBranding.primaryColor;

export const NOVA_COLORS = Array.from(
  new Set([
    installationBranding.primaryColor,
    '#002aff',
    '#06b6d4',
    '#10b981',
    '#8b5cf6',
    '#f59e0b',
    '#e11d48',
  ]),
);

export const ThemeModeSchema = z.enum(['light', 'dark', 'system']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const AppearancePreferencesSchema = z
  .object({
    Theme: ThemeModeSchema.nullish(),
    PrimaryColor: z.string().nullish(),
    HeaderColor: z.string().nullish(),
    SidebarColor: z.string().nullish(),
  })
  .passthrough();

export type AppearancePreferences = z.infer<typeof AppearancePreferencesSchema>;

const STORAGE_KEY = 'nova.appearance';
const PENDING_STORAGE_KEY = 'nova.appearance.pending';
const userStorageKey = (key: string, identityKey: string | null) =>
  identityKey ? `${key}.account.${identityKey}` : key;
let hydrateGeneration = 0;
const appearanceSaveQueues = new Map<string, Promise<void>>();
const DEFAULTS: Required<
  Pick<AppearancePreferences, 'Theme' | 'PrimaryColor' | 'HeaderColor'>
> = {
  Theme: 'system',
  PrimaryColor: DEFAULT_BRAND_COLOR,
  HeaderColor: DEFAULT_BRAND_COLOR,
};

export function resolveThemeMode(value: unknown): ThemeMode {
  const parsed = ThemeModeSchema.safeParse(value);
  return parsed.success ? parsed.data : 'system';
}

export function getNextThemeMode(value: unknown): ThemeMode {
  const current = resolveThemeMode(value);
  if (current === 'light') return 'dark';
  if (current === 'dark') return 'system';
  return 'light';
}

function normalizeAppearance(
  preferences: AppearancePreferences | null | undefined,
): AppearancePreferences {
  return {
    ...DEFAULTS,
    ...preferences,
    Theme: resolveThemeMode(preferences?.Theme),
  };
}

interface AppearanceState {
  preferences: AppearancePreferences;
  preview: AppearancePreferences;
  userId: number | null;
  identityKey: string | null;
  revision: number;
  ready: boolean;
  hydrate: (userId?: number | null, identityKey?: string | null) => Promise<void>;
  previewChanges: (preferences: AppearancePreferences) => void;
  discardPreview: () => void;
  commit: (preferences: AppearancePreferences) => Promise<void>;
}

export const useAppearanceStore = create<AppearanceState>((set) => ({
  preferences: DEFAULTS,
  preview: DEFAULTS,
  userId: null,
  identityKey: null,
  revision: 0,
  ready: false,
  hydrate: async (userId = null, identityKey = null) => {
    const generation = ++hydrateGeneration;
    const raw = userId
      ? await storage.getItem(userStorageKey(STORAGE_KEY, identityKey))
      : null;
    let parsed: ReturnType<
      typeof AppearancePreferencesSchema.safeParse
    > | null = null;
    try {
      parsed = raw
        ? AppearancePreferencesSchema.safeParse(JSON.parse(raw))
        : null;
    } catch {
      parsed = null;
    }
    const preferences = parsed?.success
      ? normalizeAppearance(parsed.data)
      : DEFAULTS;
    if (generation === hydrateGeneration)
      set({ preferences, preview: preferences, userId, identityKey, ready: true });
  },
  previewChanges: (preferences) =>
    set((state) => ({
      preview: { ...state.preview, ...preferences },
      revision: state.revision + 1,
    })),
  discardPreview: () => set((state) => ({ preview: state.preferences })),
  commit: async (preferences) => {
    const next = normalizeAppearance(preferences);
    const userId = useAppearanceStore.getState().userId;
    const identityKey = useAppearanceStore.getState().identityKey;
    if (!userId)
      throw new Error('No se pueden guardar preferencias sin una sesión activa.');
    await storage.setItem(
      userStorageKey(STORAGE_KEY, identityKey),
      JSON.stringify(next),
    );
    set((state) =>
      state.userId === userId && state.identityKey === identityKey
        ? {
            preferences: next,
            preview: next,
            revision: state.revision + 1,
          }
        : state,
    );
  },
}));

export async function loadServerAppearance(
  userId: number,
  identityKey = getActiveIdentityKey() ?? undefined,
): Promise<AppearancePreferences | null> {
  try {
    const response = await getForUser(
      '/SecUserPreference/MyPreferences',
      userId,
      {},
      identityKey,
    );
    return (
      createResponseApiSchema(AppearancePreferencesSchema.nullish()).parse(
        response.data,
      ).Data ?? null
    );
  } catch {
    return null;
  }
}

export async function saveServerAppearance(
  preferences: AppearancePreferences,
  userId: number,
  identityKey = getActiveIdentityKey() ?? undefined,
): Promise<AppearancePreferences> {
  try {
    const response = await postForUser(
      '/SecUserPreference/Save',
      preferences,
      userId,
      {},
      identityKey,
    );
    return (
      createResponseApiSchema(AppearancePreferencesSchema).parse(response.data)
        .Data ?? preferences
    );
  } catch (error) {
    throw new Error(getApiErrorMessage(error), { cause: error });
  }
}

function saveServerAppearanceInOrder(
  preferences: AppearancePreferences,
  userId: number,
  identityKey: string,
): Promise<AppearancePreferences> {
  const previous = appearanceSaveQueues.get(identityKey) ?? Promise.resolve();
  const save = previous
    .catch(() => undefined)
    .then(() => saveServerAppearance(preferences, userId, identityKey));
  const tail = save.then(
    () => undefined,
    () => undefined,
  );
  appearanceSaveQueues.set(identityKey, tail);
  void tail.then(() => {
    if (appearanceSaveQueues.get(identityKey) === tail)
      appearanceSaveQueues.delete(identityKey);
  });
  return save;
}

export async function queueAppearanceSync(
  preferences: AppearancePreferences,
  userId = useAppearanceStore.getState().userId,
  identityKey = useAppearanceStore.getState().identityKey,
): Promise<void> {
  if (!userId || !identityKey)
    throw new Error('No se pueden encolar preferencias sin una sesión activa.');
  await storage.setItem(
    userStorageKey(PENDING_STORAGE_KEY, identityKey),
    JSON.stringify(preferences),
  );
}

export async function saveOrQueueAppearance(
  preferences: AppearancePreferences,
  userId = useAppearanceStore.getState().userId,
  identityKey = useAppearanceStore.getState().identityKey,
): Promise<'synced' | 'pending'> {
  if (!userId || !identityKey)
    throw new Error('No se pueden sincronizar preferencias sin una sesión activa.');
  const queueKey = userStorageKey(PENDING_STORAGE_KEY, identityKey);
  const queued = JSON.stringify(preferences);
  await storage.setItem(queueKey, queued);
  if (
    useAppearanceStore.getState().userId !== userId ||
    useAppearanceStore.getState().identityKey !== identityKey
  ) return 'pending';
  try {
    await saveServerAppearanceInOrder(preferences, userId, identityKey);
    if (
      useAppearanceStore.getState().userId !== userId ||
      useAppearanceStore.getState().identityKey !== identityKey
    ) return 'pending';
    if ((await storage.getItem(queueKey)) === queued)
      await storage.removeItem(queueKey);
    return 'synced';
  } catch {
    return 'pending';
  }
}

export async function flushPendingAppearance(
  userId = useAppearanceStore.getState().userId,
  identityKey = useAppearanceStore.getState().identityKey,
): Promise<boolean> {
  if (
    !userId || !identityKey ||
    useAppearanceStore.getState().userId !== userId ||
    useAppearanceStore.getState().identityKey !== identityKey
  ) return false;
  const queueKey = userStorageKey(PENDING_STORAGE_KEY, identityKey);
  const raw = await storage.getItem(queueKey);
  if (!raw) return true;
  if (
    useAppearanceStore.getState().userId !== userId ||
    useAppearanceStore.getState().identityKey !== identityKey
  ) return false;
  try {
    const parsed = AppearancePreferencesSchema.parse(JSON.parse(raw));
    await saveServerAppearanceInOrder(parsed, userId, identityKey);
    if (
      useAppearanceStore.getState().userId !== userId ||
      useAppearanceStore.getState().identityKey !== identityKey
    ) return false;
    if ((await storage.getItem(queueKey)) === raw)
      await storage.removeItem(queueKey);
    return true;
  } catch {
    return false;
  }
}

const DARK_PRIMARY_MIN_LUMINANCE = 0.26;

function getRgbChannels(hexColor: string) {
  const safe = /^#[0-9a-f]{6}$/i.test(hexColor) ? hexColor : DEFAULT_BRAND_COLOR;
  return {
    red: Number.parseInt(safe.slice(1, 3), 16),
    green: Number.parseInt(safe.slice(3, 5), 16),
    blue: Number.parseInt(safe.slice(5, 7), 16),
  };
}

function getRelativeLuminance(red: number, green: number, blue: number): number {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgbToHsl(red: number, green: number, blue: number) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h / 6) * 360, s, l };
}

function hslToRgb(h: number, s: number, l: number) {
  const hue = h / 360;
  if (s === 0) {
    const v = l * 255;
    return { red: v, green: v, blue: v };
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    red: hue2rgb(p, q, hue + 1 / 3) * 255,
    green: hue2rgb(p, q, hue) * 255,
    blue: hue2rgb(p, q, hue - 1 / 3) * 255,
  };
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
}

/**
 * Eleva la luminosidad de colores primarios oscuros (p. ej. #073E1E o #002aff)
 * en modo oscuro, preservando el tono para garantizar contraste en iconos,
 * badges y botones sobre superficies oscuras.
 */
export function getDarkModePrimaryColor(hexColor: string): string {
  const safe = /^#[0-9a-f]{6}$/i.test(hexColor) ? hexColor : DEFAULT_BRAND_COLOR;
  const { red, green, blue } = getRgbChannels(safe);
  if (getRelativeLuminance(red, green, blue) >= DARK_PRIMARY_MIN_LUMINANCE) {
    return safe;
  }
  const { h, s, l } = rgbToHsl(red, green, blue);
  const clampedS = Math.min(s, 0.78);
  let low = l;
  let high = 0.85;
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    const candidate = hslToRgb(h, clampedS, mid);
    if (
      getRelativeLuminance(candidate.red, candidate.green, candidate.blue) <
      DARK_PRIMARY_MIN_LUMINANCE
    ) {
      low = mid;
    } else {
      high = mid;
    }
  }
  const resolved = hslToRgb(h, clampedS, high);
  return `#${toHex(resolved.red)}${toHex(resolved.green)}${toHex(resolved.blue)}`;
}

export function getPrimaryForegroundHsl(hexColor: string): string {
  const { red, green, blue } = getRgbChannels(hexColor);
  const luminance = getRelativeLuminance(red, green, blue);
  return 1.05 / (luminance + 0.05) >= 4.5 ? '0 0% 98.5%' : '221 39% 11%';
}

export function hexToHslChannels(hex: string): string {
  const safe = /^#[0-9a-f]{6}$/i.test(hex) ? hex : DEFAULT_BRAND_COLOR;
  const [r, g, b] = [1, 3, 5].map(
    (index) => Number.parseInt(safe.slice(index, index + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
  }
  hue = Math.round(hue * 60);
  if (hue < 0) hue += 360;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  return `${hue} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%`;
}

export function headerUsesDarkForeground(color: string): boolean {
  if (!/^#[\da-f]{6}$/i.test(color)) return false;
  const { red, green, blue } = getRgbChannels(color);
  return getRelativeLuminance(red, green, blue) > 0.179;
}
