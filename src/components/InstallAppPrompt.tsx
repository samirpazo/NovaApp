import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Download, Share, Smartphone, X } from 'lucide-react-native';
import { installationBranding } from '@/lib/installationBranding';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type DeviceKind = 'android' | 'ios' | 'desktop';

function detectDeviceKind(): DeviceKind {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  return 'desktop';
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches)
  );
}

export function InstallAppPrompt() {
  const [visible, setVisible] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const device = useMemo<DeviceKind>(
    () => (Platform.OS === 'web' ? detectDeviceKind() : 'desktop'),
    [],
  );

  const apkUrl = useMemo(() => {
    const envUrl = process.env.EXPO_PUBLIC_ANDROID_APK_URL?.trim();
    if (envUrl) return envUrl;
    return installationBranding.preset === 'avofruit'
      ? '/downloads/avoprime.apk'
      : '/downloads/novaapp.apk';
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    setStandalone(isRunningStandalone());

    const handler = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (Platform.OS !== 'web' || standalone) {
    return null;
  }

  const handleDownloadApk = () => {
    if (typeof window === 'undefined') return;
    window.open(apkUrl, '_blank', 'noopener,noreferrer');
  };

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      setVisible(false);
    }
  };

  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [
          styles.trigger,
          pressed && styles.triggerPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Instalar ${installationBranding.appName}`}
      >
        <Smartphone size={13} color="#cbd5e1" />
        <Text style={styles.triggerText}>Instalar App en tu celular</Text>
      </Pressable>

      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={() => setVisible(false)}
      >
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setVisible(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Smartphone
                  size={18}
                  color={installationBranding.primaryColor}
                />
                <Text style={styles.modalTitle}>
                  Instalar {installationBranding.appName}
                </Text>
              </View>
              <Pressable
                onPress={() => setVisible(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
              >
                <X size={18} color="#64748b" />
              </Pressable>
            </View>

            {device === 'android' ? (
              <View style={styles.body}>
                <Text style={styles.desc}>
                  Instala la aplicación oficial en tu celular Android para
                  trabajar en campo a pantalla completa y con sincronización
                  offline.
                </Text>

                <Pressable
                  onPress={handleDownloadApk}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    { backgroundColor: installationBranding.primaryColor },
                    pressed && styles.btnPressed,
                  ]}
                >
                  <Download size={16} color="#ffffff" />
                  <Text style={styles.primaryBtnText}>
                    Descargar APK (Android)
                  </Text>
                </Pressable>

                <View style={styles.stepsBox}>
                  <Text style={styles.stepText}>
                    1. Descarga el archivo .apk y tócalo para abrirlo.
                  </Text>
                  <Text style={styles.stepText}>
                    2. Si Android lo solicita, activa «Permitir desde esta
                    fuente» y pulsa Instalar.
                  </Text>
                </View>

                {deferredPrompt ? (
                  <Pressable
                    onPress={handleInstallPwa}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      pressed && styles.btnPressed,
                    ]}
                  >
                    <Smartphone size={15} color="#0f172a" />
                    <Text style={styles.secondaryBtnText}>
                      O instalar acceso rápido (PWA)
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : device === 'ios' ? (
              <View style={styles.body}>
                <Text style={styles.desc}>
                  En iPhone o iPad instala {installationBranding.appName} como
                  aplicación en pantalla completa desde Safari:
                </Text>
                <View style={styles.stepsBox}>
                  <View style={styles.iosStepRow}>
                    <Share size={15} color={installationBranding.primaryColor} />
                    <Text style={styles.stepText}>
                      1. Toca el botón Compartir en la barra inferior de Safari.
                    </Text>
                  </View>
                  <Text style={styles.stepText}>
                    2. Desliza y selecciona «Agregar a inicio».
                  </Text>
                  <Text style={styles.stepText}>
                    3. Toca «Agregar» y abre la app desde tu pantalla de inicio.
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.body}>
                <Text style={styles.desc}>
                  Descarga el instalador Android (.apk) para enviarlo o
                  instalarlo en los equipos de campo, o abre esta página desde
                  tu celular.
                </Text>
                <Pressable
                  onPress={handleDownloadApk}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    { backgroundColor: installationBranding.primaryColor },
                    pressed && styles.btnPressed,
                  ]}
                >
                  <Download size={16} color="#ffffff" />
                  <Text style={styles.primaryBtnText}>
                    Descargar APK para Android
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  triggerPressed: {
    opacity: 0.75,
  },
  triggerText: {
    fontSize: 12,
    color: '#cbd5e1',
    fontWeight: '500',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 22,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  body: {
    gap: 12,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
    color: '#475569',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '600',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  secondaryBtnText: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '500',
  },
  btnPressed: {
    opacity: 0.85,
  },
  stepsBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  iosStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepText: {
    fontSize: 12,
    lineHeight: 17,
    color: '#334155',
    flexShrink: 1,
  },
});
