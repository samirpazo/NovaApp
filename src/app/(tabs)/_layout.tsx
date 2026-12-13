import { AppHeader } from '@/components/layout/AppHeader';
import { useSyncIndicators } from '@/sync/useSyncIndicators';
import {
  DEFAULT_BRAND_COLOR,
  getDarkModePrimaryColor,
  useAppearanceStore,
} from '@/theme/appearance';
import { Tabs } from 'expo-router';
import {
  CircleUserRound,
  ClipboardList,
  LayoutGrid,
  RefreshCw,
} from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { useWindowDimensions } from 'react-native';

const icon = (Icon: typeof ClipboardList) =>
  function TabIcon({ color, size }: { color: string; size: number }) {
    return (
      <Icon
        color={color}
        size={size}
        strokeWidth={2}
      />
    );
  };

const badge = (count: number) => (count > 99 ? '99+' : count || undefined);

export default function TabLayout() {
  const { colorScheme } = useColorScheme();
  const { width } = useWindowDimensions();
  const dark = colorScheme === 'dark';
  const horizontalGutter = width < 768 ? 16 : 24;
  const { conflicts, pendingChanges } = useSyncIndicators();
  const rawPrimary = useAppearanceStore(
    (state) => state.preview.PrimaryColor || DEFAULT_BRAND_COLOR,
  );
  const activeTint = dark ? getDarkModePrimaryColor(rawPrimary) : rawPrimary;

  return (
    <Tabs
      screenOptions={{
        header: () => (
          <AppHeader
            pendingChanges={pendingChanges}
            sceneGutter={horizontalGutter}
          />
        ),
        sceneStyle: {
          backgroundColor: dark ? '#111315' : '#f4f6f8',
          paddingHorizontal: horizontalGutter,
        },
        tabBarActiveTintColor: activeTint,
        tabBarInactiveTintColor: dark ? '#8e98a6' : '#64748b',
        tabBarStyle: {
          backgroundColor: dark ? '#1a1d21' : '#ffffff',
          borderTopColor: dark ? '#2c313a' : '#dfe4ea',
          height: 60,
          paddingTop: 5,
          paddingBottom: 5,
        },
        tabBarLabelStyle: {
          fontFamily: 'Poppins_600SemiBold',
          fontSize: 10,
          letterSpacing: 0,
        },
      }}
    >
      <Tabs.Screen
        name="technical-visits"
        options={{ title: 'Visitas', tabBarIcon: icon(ClipboardList) }}
      />
      <Tabs.Screen
        name="sync"
        options={{
          title: 'Sincronizar',
          tabBarBadge: badge(pendingChanges + conflicts),
          tabBarBadgeStyle: {
            backgroundColor: conflicts > 0 ? '#ef4444' : '#f59e0b',
            color: conflicts > 0 ? '#ffffff' : '#18181b',
            fontFamily: 'Poppins_600SemiBold',
            fontSize: 8,
          },
          tabBarIcon: icon(RefreshCw),
        }}
      />
      <Tabs.Screen
        name="modules"
        options={{ title: 'Módulos', tabBarIcon: icon(LayoutGrid) }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Perfil', tabBarIcon: icon(CircleUserRound) }}
      />
      <Tabs.Screen
        name="index"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="conflicts"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="appearance"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="conflict-resolution"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="sync-details"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="technical-visit-detail"
        options={{
          href: null,
          header: () => (
            <AppHeader
              pendingChanges={pendingChanges}
              sceneGutter={0}
            />
          ),
          sceneStyle: {
            backgroundColor: dark ? '#111315' : '#f4f6f8',
            paddingHorizontal: 0,
          },
        }}
      />
    </Tabs>
  );
}
