import type { ImageSourcePropType } from 'react-native';
import { z } from 'zod';
import configuration from '../config/installation.json';

const lockupBoxSchema = z.strictObject({
  x: z.number().min(0),
  y: z.number().min(0),
  width: z.number().positive(),
  height: z.number().positive(),
});

const lockupSchema = z.strictObject({
  width: z.number().positive(),
  height: z.number().positive(),
  isotype: lockupBoxSchema,
  wordmark: lockupBoxSchema,
});

export const installationBrandingSchema = z.strictObject({
  preset: z.enum(['avofruit', 'nova']),
  name: z.string().trim().min(1).max(80),
  appName: z.string().trim().min(1).max(80),
  legalName: z.string().trim().min(1).max(160),
  taxId: z.string().regex(/^\d{11}$/),
  url: z.string().url(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  primaryBorderColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  splashColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  privacyUrl: z.string().url().optional(),
  arcoEmail: z.string().email().optional(),
  lockup: lockupSchema.nullable().optional(),
});

export type InstallationBranding = z.infer<typeof installationBrandingSchema>;

export const installationBranding: InstallationBranding =
  installationBrandingSchema.parse(configuration);

export const DEFAULT_PRIVACY_URL = 'https://novacoreperu.com/privacidad';
export const DEFAULT_ARCO_EMAIL = 'privacidad@novacoreperu.com';

export function getPrivacyUrl(): string {
  return installationBranding.privacyUrl || DEFAULT_PRIVACY_URL;
}

export function getArcoEmail(): string {
  return installationBranding.arcoEmail || DEFAULT_ARCO_EMAIL;
}

interface PresetAssetSet {
  isotypeLight: ImageSourcePropType;
  isotypeDark: ImageSourcePropType;
  wordmarkLight: ImageSourcePropType | null;
  wordmarkDark: ImageSourcePropType | null;
  monochrome: ImageSourcePropType;
}

const PRESET_ASSETS: Record<InstallationBranding['preset'], PresetAssetSet> = {
  avofruit: {
    isotypeLight: require('../../assets/images/avoprime_isotipo_claro.svg'),
    isotypeDark: require('../../assets/images/avoprime_isotipo_oscuro.svg'),
    wordmarkLight: require('../../assets/images/avoprime_letras_claro.svg'),
    wordmarkDark: require('../../assets/images/avoprime_letras_oscuro.svg'),
    monochrome: require('../../assets/images/avoprime_isotipo_claro.svg'),
  },
  nova: {
    isotypeLight: require('../../assets/images/logo-nova.svg'),
    isotypeDark: require('../../assets/images/logo-nova_b.svg'),
    wordmarkLight: null,
    wordmarkDark: null,
    monochrome: require('../../assets/images/logo-nova-monochrome.svg'),
  },
};

const activeAssets = PRESET_ASSETS[installationBranding.preset];

export function getInstallationIsotype(
  surface: 'light' | 'dark',
): ImageSourcePropType {
  return surface === 'dark'
    ? activeAssets.isotypeDark
    : activeAssets.isotypeLight;
}

export function getInstallationWordmark(
  surface: 'light' | 'dark',
): ImageSourcePropType | null {
  return surface === 'dark'
    ? activeAssets.wordmarkDark
    : activeAssets.wordmarkLight;
}

export function getInstallationMonochrome(): ImageSourcePropType {
  return activeAssets.monochrome;
}
