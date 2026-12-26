import { useAuthStore } from '@/auth';
import { ProfileAvatar } from '@/components/account/profile-avatar';
import { NButton } from '@/components/forms/NButton';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { ThemeToggle } from '@/components/theme-toggle';
import { loadMyProfilePhoto } from '@/lib/person-photo';
import { getLastPull, pullNova, useSyncState } from '@/sync';
import { installationBranding } from '@/lib/installationBranding';
import {
  DEFAULT_BRAND_COLOR,
  headerUsesDarkForeground,
  useAppearanceStore,
} from '@/theme/appearance';
import { useFocusEffect } from 'expo-router';
import { RefreshCw, UserRound } from 'lucide-react-native';
import * as React from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface AppHeaderProps {
  pendingChanges: number;
  sceneGutter: number;
}

const badge = (count: number) => (count > 99 ? '99+' : String(count));

export function AppHeader({ pendingChanges, sceneGutter }: AppHeaderProps) {
  const user = useAuthStore((state) => state.Session?.User);
  const [photo, setPhoto] = React.useState<string | null>(null);
  const headerColor = useAppearanceStore(
    (state) => state.preview.HeaderColor || DEFAULT_BRAND_COLOR,
  );
  const darkForeground = headerUsesDarkForeground(headerColor);
  const foregroundClass = darkForeground ? 'text-zinc-950' : 'text-white';
  const iconColor = darkForeground ? '#09090b' : '#ffffff';
  const sync = useSyncState();
  const insets = useSafeAreaInsets();
  const pending = pendingChanges > 0;

  React.useEffect(() => {
    let active = true;
    void loadMyProfilePhoto()
      .then((source) => {
        if (active) setPhoto(source);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.UsrID]);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;
      void getLastPull().then((lastPull) => {
        if (!active) return;
        if (lastPull && !useSyncState.getState().LastPull) {
          useSyncState.getState().completePull(lastPull);
        }
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const label =
    sync.Status === 'syncing'
      ? 'Sincronizando'
      : sync.Status === 'error'
        ? 'Error de sincronización'
        : pending
          ? 'Cambios pendientes'
          : sync.LastPull
            ? 'Sincronizado'
            : 'Sin sincronización inicial';
  const dotClass =
    sync.Status === 'error'
      ? 'bg-destructive'
      : sync.Status === 'syncing' || pending || !sync.LastPull
        ? 'bg-warning'
        : 'bg-success';

  const headerContainerStyle = (
    Platform.OS === 'web'
      ? {
          marginHorizontal: -sceneGutter,
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 0,
          backgroundColor: headerColor,
          borderBottomColor: darkForeground
            ? 'rgba(0,0,0,0.16)'
            : 'rgba(255,255,255,0.24)',
        }
      : {
          marginHorizontal: -sceneGutter,
          paddingTop: Math.max(insets.top, 0),
          paddingBottom: 0,
          backgroundColor: headerColor,
          borderBottomColor: darkForeground
            ? 'rgba(0,0,0,0.16)'
            : 'rgba(255,255,255,0.24)',
        }
  ) as ViewStyle;

  return (
    <View
      className="border-b"
      style={headerContainerStyle}
    >
      <View className="mx-auto h-[50px] w-full max-w-5xl flex-row items-center gap-2.5 px-3">
        <View
          className="h-8 w-8 items-center justify-center rounded-md"
          style={{
            backgroundColor: darkForeground
              ? 'rgba(0,0,0,0.08)'
              : 'rgba(255,255,255,0.16)',
          }}
        >
          {photo ? (
            <ProfileAvatar
              source={photo}
              size={32}
            />
          ) : (
            <UserRound
              size={16}
              color={iconColor}
              className={foregroundClass}
            />
          )}
        </View>
        <View className="min-w-0 flex-1">
          <Text
            variant="small"
            numberOfLines={1}
            className={foregroundClass}
          >
            {user?.FullName || user?.UsrName || installationBranding.name}
          </Text>
          <View className="flex-row items-center gap-1.5">
            <View className={`h-2 w-2 rounded-full ${dotClass}`} />
            <Text
              variant="caption"
              numberOfLines={1}
              className={`${foregroundClass} opacity-80`}
            >
              {label}
            </Text>
          </View>
        </View>
        <ThemeToggle darkForeground={darkForeground} />
        <View className="relative">
          <NButton
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={sync.Status === 'syncing'}
            onPress={() =>
              void pullNova()
                .then((result) =>
                  toast.success(
                    result.Uploaded > 0
                      ? `Sincronizado · ${result.Uploaded} enviado${result.Uploaded === 1 ? '' : 's'}`
                      : 'Datos sincronizados correctamente',
                  ),
                )
                .catch((error) =>
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : 'Error al sincronizar',
                  ),
                )
            }
            accessibilityLabel={
              sync.Status === 'syncing' ? 'Sincronizando' : 'Sincronizar ahora'
            }
          >
            <RefreshCw
              size={17}
              color={iconColor}
              className={
                sync.Status === 'syncing'
                  ? `animate-spin ${foregroundClass}`
                  : foregroundClass
              }
              style={sync.Status === 'syncing' ? { opacity: 0.55 } : undefined}
            />
          </NButton>
        </View>
      </View>
    </View>
  );
}
