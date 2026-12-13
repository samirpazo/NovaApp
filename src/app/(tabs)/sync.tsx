import { NButton } from '@/components/forms/NButton';
import { NSyncConnectionNotice } from '@/components/sync/sync-connection-notice';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { formatters } from '@/lib/formatter';
import { pullNova, useSyncState } from '@/sync';
import { useSyncIndicators } from '@/sync/useSyncIndicators';
import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  GitCompareArrows,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react-native';
import { ScrollView, View } from 'react-native';

export default function SyncTab() {
  const router = useRouter();
  const sync = useSyncState();
  const { conflicts } = useSyncIndicators();

  const synchronize = async () => {
    try {
      const result = await pullNova();
      toast.success(
        result.Uploaded > 0
          ? `Sincronizado · ${result.Uploaded} enviado${result.Uploaded === 1 ? '' : 's'}, ${result.Downloaded} recibido${result.Downloaded === 1 ? '' : 's'}`
          : 'Datos sincronizados correctamente',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'No se pudo completar la sincronización',
      );
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="mx-auto w-full max-w-3xl gap-3 pb-20 pt-3"
    >
      <View>
        <Text className="font-poppins-semibold text-lg">Sincronización</Text>
        <Text variant="caption">
          Envía cambios y actualiza los datos locales
        </Text>
      </View>
      <NSyncConnectionNotice />
      {conflicts > 0 ? (
        <Card className="gap-2 border-destructive/40 bg-destructive/10 p-3">
          <View className="flex-row items-center gap-2">
            <GitCompareArrows
              size={17}
              className="text-destructive"
            />
            <View className="min-w-0 flex-1">
              <Text variant="small">
                {conflicts} conflicto{conflicts === 1 ? '' : 's'} pendiente
                {conflicts === 1 ? '' : 's'}
              </Text>
              <Text variant="caption">
                Resuelve las diferencias antes de continuar sincronizando
              </Text>
            </View>
          </View>
          <NButton
            className="h-9"
            variant="destructive"
            onPress={() => router.push('/conflicts')}
          >
            <GitCompareArrows
              size={15}
              className="text-destructive-foreground"
            />
            <Text>Revisar conflictos</Text>
          </NButton>
        </Card>
      ) : null}
      <Card className="gap-3 p-3">
        <View className="flex-row items-center gap-2">
          <RefreshCw
            size={17}
            className="text-primary"
          />
          <View className="min-w-0 flex-1">
            <Text variant="small">Actualizar datos</Text>
            <Text variant="caption">
              Envía tus cambios y recibe la información más reciente
            </Text>
          </View>
        </View>
        <NButton
          className="h-10"
          disabled={sync.Status === 'syncing'}
          onPress={() => void synchronize()}
        >
          <RefreshCw
            size={15}
            className="text-primary-foreground"
          />
          <Text>
            {sync.Status === 'syncing'
              ? 'Sincronizando...'
              : 'Sincronizar ahora'}
          </Text>
        </NButton>
        {sync.Error ? (
          <Text className="text-sm text-destructive">{sync.Error}</Text>
        ) : null}
      </Card>
      {sync.LastPull ? (
        <Card className="gap-2 p-3">
          <View className="flex-row items-center gap-2">
            <CheckCircle2
              size={18}
              className="text-success"
            />
            <Text variant="small">Última sincronización</Text>
          </View>
          <Text variant="caption">
            {formatters.datetime(sync.LastPull.FinishedAt)}
          </Text>
          <View className="flex-row justify-between border-t border-border pt-2">
            <Text variant="caption">
              Descargados: {sync.LastPull.Downloaded}
            </Text>
            <Text variant="caption">Enviados: {sync.LastPull.Uploaded}</Text>
          </View>
        </Card>
      ) : null}
      <NButton
        className="h-9"
        variant="outline"
        onPress={() => router.push('/sync-details')}
      >
        <SlidersHorizontal
          size={15}
          className="text-foreground"
        />
        <Text>Ver detalles técnicos</Text>
      </NButton>
      <NButton
        className="h-9"
        variant="outline"
        onPress={() => router.push('/conflicts')}
      >
        <GitCompareArrows
          size={15}
          className="text-foreground"
        />
        <Text>
          Conflictos{conflicts > 0 ? ` (${conflicts})` : ''}
        </Text>
      </NButton>
    </ScrollView>
  );
}
