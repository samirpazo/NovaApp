import * as React from 'react';
import { AppState, View } from 'react-native';
import { DateTime } from 'luxon';
import { useAuthStore } from '@/auth/store';
import { NButton } from '@/components/forms/NButton';
import { Text } from '@/components/ui/text';
import { formatters } from '@/lib/formatter';
import { installationBranding } from '@/lib/installationBranding';
import {
  LICENSE_ENFORCEMENT,
  initializeLicense,
  renewLicense,
  resetLicenseContext,
  useLicenseStore,
} from '@/licensing/service';

export function useLicenseLifecycle(userId: number | null) {
  React.useEffect(() => {
    if (!LICENSE_ENFORCEMENT) return;
    resetLicenseContext();
    if (!userId) return;
    const refresh = () => {
      void initializeLicense(userId)
        .then(() => renewLicense())
        .catch(() => undefined);
    };
    refresh();
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const timer = setInterval(refresh, 60_000);
    return () => {
      foreground.remove();
      clearInterval(timer);
      resetLicenseContext();
    };
  }, [userId]);
}

export function NLicenseNotice() {
  const userId = useAuthStore((state) => state.Session?.User.UsrID);
  const license = useLicenseStore();
  const [busy, setBusy] = React.useState(false);
  if (!LICENSE_ENFORCEMENT || !userId) return null;
  const remaining = license.ExpiresAtUtc
    ? DateTime.fromISO(license.ExpiresAtUtc).diffNow('days').days
    : 0;
  if (license.State === 'valid' && remaining > 7 && !license.Message)
    return null;
  const retry = async () => {
    setBusy(true);
    try {
      await renewLicense(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View
      accessibilityRole="alert"
      className="gap-1 border-b border-destructive/30 bg-background px-4 py-2"
    >
      <Text variant="small">
        {license.State === 'valid'
          ? license.Message
            ? 'Permiso offline vigente'
            : 'Licencia offline próxima a vencer'
          : `Licencia de ${installationBranding.appName}`}
      </Text>
      <Text variant="caption">
        {license.State === 'valid'
          ? `${license.Message ? `${license.Message} ` : ''}Puedes trabajar sin red hasta ${formatters.datetime(license.ExpiresAtUtc)}. Conéctate para renovar.`
          : (license.Message ??
            'Verificando la licencia. Los datos locales siguen guardados.')}
      </Text>
      <NButton
        variant="outline"
        disabled={busy}
        onPress={() => void retry()}
      >
        <Text>{busy ? 'Verificando...' : 'Renovar licencia'}</Text>
      </NButton>
    </View>
  );
}
