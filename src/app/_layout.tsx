import '@/global.css';
import '@/lib/nativewind-interop';

import {
  Poppins_400Regular,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from '@expo-google-fonts/poppins';
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from '@react-navigation/native';
import { PortalHost } from '@rn-primitives/portal';
import { NToastHost } from '@/components/ui/toast';
import { Stack, usePathname } from 'expo-router';
import Head from 'expo-router/head';
import { installationBranding } from '@/lib/installationBranding';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme, vars } from 'nativewind';
import * as React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Platform, View } from 'react-native';
import { AuthGate } from '@/auth';
import { useAuthStore } from '@/auth/store';
import { registerBackgroundSync } from '@/sync/background-task';
import { syncScheduler } from '@/sync/scheduler';
import {
  DEFAULT_BRAND_COLOR,
  getDarkModePrimaryColor,
  getPrimaryForegroundHsl,
  hexToHslChannels,
  headerUsesDarkForeground,
  resolveThemeMode,
  useAppearanceStore,
} from '@/theme/appearance';

const LIGHT_SEMANTIC_VARS: Record<string, string> = {
  '--background': '210 20% 96.5%',
  '--foreground': '220 20% 14%',
  '--card': '0 0% 100%',
  '--card-foreground': '220 20% 14%',
  '--secondary': '214 20% 93%',
  '--secondary-foreground': '220 18% 20%',
  '--muted': '214 20% 93%',
  '--muted-foreground': '215 16% 42%',
  '--accent': '214 20% 92%',
  '--accent-foreground': '220 18% 20%',
  '--destructive': '0 72% 48%',
  '--destructive-foreground': '0 0% 98.5%',
  '--success': '152 68% 36%',
  '--success-foreground': '0 0% 100%',
  '--warning': '38 92% 48%',
  '--warning-foreground': '30 30% 12%',
  '--border': '214 18% 86%',
  '--input': '214 18% 80%',
};

const DARK_SEMANTIC_VARS: Record<string, string> = {
  '--background': '216 14% 7.5%',
  '--foreground': '210 20% 96%',
  '--card': '216 13% 11.5%',
  '--card-foreground': '210 20% 96%',
  '--secondary': '216 12% 17%',
  '--secondary-foreground': '210 20% 96%',
  '--muted': '216 12% 16%',
  '--muted-foreground': '215 14% 66%',
  '--accent': '216 12% 18%',
  '--accent-foreground': '210 20% 96%',
  '--destructive': '0 72% 58%',
  '--destructive-foreground': '0 0% 98.5%',
  '--success': '152 68% 40%',
  '--success-foreground': '0 0% 100%',
  '--warning': '42 94% 58%',
  '--warning-foreground': '30 30% 10%',
  '--border': '215 14% 21%',
  '--input': '215 14% 26%',
};

const ROUTE_TITLES: Record<string, string> = {
  '/login': 'Iniciar Sesión',
  '/technical-visits': 'Visitas Técnicas',
  '/technical-visit-detail': 'Detalle de Visita',
  '/sync': 'Sincronizar',
  '/modules': 'Módulos',
  '/profile': 'Perfil',
  '/appearance': 'Apariencia',
  '/conflicts': 'Conflictos',
  '/conflict-resolution': 'Resolver Conflictos',
  '/sync-details': 'Detalle de Sincronización',
};

function WebDocumentTitle({ isDark }: { isDark: boolean }) {
  const pathname = usePathname();
  const pageTitle = ROUTE_TITLES[pathname] ?? null;
  const fullTitle = pageTitle
    ? `${pageTitle} | ${installationBranding.appName}`
    : installationBranding.appName;

  React.useEffect(() => {
    if (Platform.OS !== 'web') return;
    document.title = fullTitle;
    const frame = requestAnimationFrame(() => {
      if (document.title !== fullTitle) {
        document.title = fullTitle;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [fullTitle]);

  // Sincronizar theme-color y fondo de html/body/#root en Web / PWA (iOS/Android)
  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const bgColor =
      pathname === '/login' ? '#14181e' : isDark ? '#111827' : '#F9FAFB';
    document.documentElement.style.backgroundColor = bgColor;
    document.body.style.backgroundColor = bgColor;
    const rootEl = document.getElementById('root');
    if (rootEl) rootEl.style.backgroundColor = bgColor;

    const existing = document.querySelectorAll('meta[name="theme-color"]');
    if (existing.length === 0) {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('content', bgColor);
      document.head.appendChild(meta);
    } else {
      existing.forEach((el) => el.setAttribute('content', bgColor));
    }
  }, [isDark, pathname]);

  if (Platform.OS !== 'web') return null;

  return (
    <Head>
      <title>{fullTitle}</title>
    </Head>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });
  const { colorScheme, setColorScheme } = useColorScheme();
  const appearance = useAppearanceStore((state) => state.preview);
  const appearanceUserId = useAppearanceStore((state) => state.userId);
  const sessionUserId = useAuthStore((state) => state.Session?.User.UsrID ?? null);
  const appearanceReady = useAppearanceStore((state) => state.ready);
  const hydrateAppearance = useAppearanceStore((state) => state.hydrate);
  const safeAppearance =
    appearanceUserId === sessionUserId
      ? appearance
      : {
          Theme: 'system' as const,
          PrimaryColor: DEFAULT_BRAND_COLOR,
          HeaderColor: DEFAULT_BRAND_COLOR,
        };
  const isDark = colorScheme === 'dark';
  const setColorSchemeRef = React.useRef(setColorScheme);

  setColorSchemeRef.current = setColorScheme;

  React.useEffect(() => {
    void hydrateAppearance();
  }, [hydrateAppearance]);

  // La sincronización en segundo plano solo arranca con una cuenta activa: sin
  // sesión local no hay nada que sincronizar.
  React.useEffect(() => {
    if (!sessionUserId) return;
    void syncScheduler.start();
    void registerBackgroundSync();
    return () => syncScheduler.stop();
  }, [sessionUserId]);

  React.useEffect(() => {
    if (!appearanceReady) return;
    const themeMode = resolveThemeMode(safeAppearance.Theme);
    if (Platform.OS !== 'web' || themeMode !== 'system') {
      setColorSchemeRef.current(themeMode);
      return;
    }

    setColorSchemeRef.current('system');
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const syncSystemClass = () => {
      document.documentElement.classList.toggle('dark', mediaQuery.matches);
    };
    syncSystemClass();
    mediaQuery.addEventListener('change', syncSystemClass);
    return () => mediaQuery.removeEventListener('change', syncSystemClass);
  }, [safeAppearance.Theme, appearanceReady]);

  if (!fontsLoaded || !appearanceReady) return null;

  const rawPrimary = safeAppearance.PrimaryColor || DEFAULT_BRAND_COLOR;
  const resolvedPrimary = isDark
    ? getDarkModePrimaryColor(rawPrimary)
    : rawPrimary;
  const themeVars = vars({
    ...(isDark ? DARK_SEMANTIC_VARS : LIGHT_SEMANTIC_VARS),
    '--primary': hexToHslChannels(resolvedPrimary),
    '--primary-foreground': getPrimaryForegroundHsl(resolvedPrimary),
    '--ring': hexToHslChannels(resolvedPrimary),
    '--primary-selection': `${hexToHslChannels(resolvedPrimary)} / ${isDark ? '18%' : '15%'}`,
  });

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View
        className={isDark ? 'dark flex-1 bg-background' : 'flex-1 bg-background'}
        style={themeVars}
      >
        <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
          <StatusBar
            style={
              headerUsesDarkForeground(
                safeAppearance.HeaderColor || DEFAULT_BRAND_COLOR,
              )
                ? 'dark'
                : 'light'
            }
          />
          <AuthGate>
            <WebDocumentTitle isDark={isDark} />
            <Stack screenOptions={{ headerShown: false }} />
          </AuthGate>
          <PortalHost />
          <NToastHost />
        </ThemeProvider>
      </View>
    </GestureHandlerRootView>
  );
}
