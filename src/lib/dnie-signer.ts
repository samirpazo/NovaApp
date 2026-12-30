import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface NfcStatus {
  available: boolean;
  enabled: boolean;
}

export interface DnieStageEvent {
  stage: number;
  label: string;
}

export interface SignPdfOptions {
  inputPath: string;
  outputPath: string;
  expectedDni: string;
  can?: string;
  pin: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  maxInputBytes: number;
  maxOutputBytes: number;
}

export interface SignPdfNativeResult {
  outputPath: string;
  sha256: string;
  message: string;
}

interface NativeNovaDnieSigner {
  isSupported(): boolean;
  getNfcStatus(): Promise<NfcStatus>;
  openNfcSettings(): Promise<boolean>;
  setScreenSecure(secure: boolean): Promise<boolean>;
  hasSavedCan(dni: string): Promise<boolean>;
  saveCan(dni: string, can: string): Promise<boolean>;
  deleteCan(dni: string): Promise<boolean>;
  cancel(): Promise<boolean>;
  signPdf(options: SignPdfOptions): Promise<SignPdfNativeResult>;
  addListener?(
    eventName: 'onStageChange',
    listener: (event: DnieStageEvent) => void,
  ): { remove: () => void };
}

const nativeModule =
  Platform.OS === 'web'
    ? null
    : requireOptionalNativeModule<NativeNovaDnieSigner>('NovaDnieSigner');

export const dnieSigner = {
  isSupported(): boolean {
    if (!nativeModule) return false;
    try {
      return Boolean(nativeModule.isSupported());
    } catch {
      return false;
    }
  },

  async getNfcStatus(): Promise<NfcStatus> {
    if (!nativeModule) return { available: false, enabled: false };
    return nativeModule.getNfcStatus();
  },

  async openNfcSettings(): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.openNfcSettings();
  },

  async setScreenSecure(secure: boolean): Promise<void> {
    if (!nativeModule) return;
    try {
      await nativeModule.setScreenSecure(secure);
    } catch {
      // Ignore on unsupported hosts
    }
  },

  async hasSavedCan(dni: string): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.hasSavedCan(dni);
  },

  async saveCan(dni: string, can: string): Promise<boolean> {
    if (!nativeModule) {
      throw new Error('Firma NFC con DNIe requiere un dispositivo físico con NFC.');
    }
    return nativeModule.saveCan(dni, can);
  },

  async deleteCan(dni: string): Promise<boolean> {
    if (!nativeModule) return false;
    return nativeModule.deleteCan(dni);
  },

  async cancel(): Promise<void> {
    if (!nativeModule) return;
    await nativeModule.cancel();
  },

  async signPdf(options: SignPdfOptions): Promise<SignPdfNativeResult> {
    if (!nativeModule) {
      throw new Error('Firma NFC con DNIe requiere un dispositivo físico con NFC.');
    }
    return nativeModule.signPdf(options);
  },

  onStageChange(listener: (event: DnieStageEvent) => void): () => void {
    if (!nativeModule?.addListener) return () => {};
    const sub = nativeModule.addListener('onStageChange', listener);
    return () => sub.remove();
  },
};
