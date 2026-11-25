import * as React from 'react';
import { View } from 'react-native';
import { useAuthStore } from '@/auth/store';
import { NButton } from '@/components/forms/NButton';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { LICENSE_ENFORCEMENT } from '@/licensing/service';
import {
  prepareLicenseRecovery,
  exportLicenseRecovery,
  type LicenseRecoveryManifest,
} from '@/licensing/recovery';

export function NLicenseRecoveryPanel() {
  const userId = useAuthStore((state) => state.Session?.User.UsrID);
  const [manifest, setManifest] =
    React.useState<LicenseRecoveryManifest | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setManifest(null);
    setError(null);
  }, [userId]);
  if (!LICENSE_ENFORCEMENT || !userId) return null;
  const prepare = async () => {
    setBusy(true);
    setError(null);
    setManifest(null);
    try {
      const next = await prepareLicenseRecovery();
      if (useAuthStore.getState().Session?.User.UsrID === userId)
        setManifest(next);
    } catch (cause) {
      if (useAuthStore.getState().Session?.User.UsrID === userId)
        setError(
          cause instanceof Error
            ? cause.message
            : 'No se pudo preparar el manifiesto.',
        );
    } finally {
      setBusy(false);
    }
  };
  const exportFile = async () => {
    if (!manifest) return;
    setBusy(true);
    setError(null);
    try {
      await exportLicenseRecovery(manifest);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo exportar el manifiesto.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="gap-2 p-3">
      <Text variant="small">Recuperación asistida de pendientes</Text>
      <Text variant="caption">
        Si la licencia venció, prepara el lote exacto para que el administrador
        autorice su recuperación. Exportar no envía datos ni los marca como
        sincronizados.
      </Text>
      <NButton
        variant="outline"
        isLoading={busy}
        onPress={() => void prepare()}
      >
        <Text>Preparar manifiesto</Text>
      </NButton>
      {manifest ? (
        <View className="gap-1">
          <Text variant="caption">
            Usuario: {manifest.UsrID} · Cambios: {manifest.ChangeCount}
          </Text>
          <Text
            variant="caption"
            selectable
          >
            {manifest.Path}
          </Text>
          <Text
            variant="caption"
            selectable
          >
            SHA256: {manifest.BodySha256}
          </Text>
          <Text variant="caption">
            Comparte el archivo solo con el operador autorizado. Tras
            recuperarlo en servidor será necesaria la reconciliación; los
            pendientes locales se conservan.
          </Text>
          <NButton
            variant="outline"
            disabled={busy}
            onPress={() => void exportFile()}
          >
            <Text>Exportar manifiesto exacto</Text>
          </NButton>
        </View>
      ) : null}
      {error ? (
        <Text
          variant="caption"
          className="text-destructive"
        >
          {error}
        </Text>
      ) : null}
    </Card>
  );
}
