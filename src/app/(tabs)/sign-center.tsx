import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  CheckCircle2,
  Clock,
  FileSignature,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react-native';
import { DateTime } from 'luxon';

import { NButton, NText } from '@/components/forms';
import { Text as NUiText } from '@/components/ui/text';
import {
  SIGN_DOC_STATUS,
  type SignDocumentItem,
} from '@/contracts/general/sign-document';
import { dnieSigner } from '@/lib/dnie-signer';
import { signDocumentService } from '@/services/general/sign-document-service';

type Scope = 'pending' | 'history';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = DateTime.fromISO(iso);
  return dt.isValid ? dt.setLocale('es-PE').toFormat('dd/MM/yyyy HH:mm') : '—';
}

export default function SignCenterScreen() {
  const router = useRouter();
  const [scope, setScope] = useState<Scope>('pending');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<SignDocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nfcSupported = dnieSigner.isSupported();

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await signDocumentService.listMine(scope, 1, 50, search);
        setItems(res.items);
        setTotal(res.total);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar tu bandeja de documentos por firmar.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [scope, search],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    void load(true);
  };

  return (
    <View className="flex-1 gap-3 py-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <FileSignature size={18} color="#002aff" />
          <Text className="font-poppins-semibold text-base text-foreground">
            Centro de firmas
          </Text>
        </View>
        <NButton
          variant="outline"
          size="sm"
          onPress={onRefresh}
          disabled={refreshing}
        >
          <RefreshCw size={14} color="#64748b" />
        </NButton>
      </View>

      {!nfcSupported && (
        <View className="flex-row items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-800 dark:bg-amber-950/40">
          <ShieldAlert size={16} color="#d97706" />
          <Text className="flex-1 font-poppins text-xs text-amber-800 dark:text-amber-200">
            Puedes revisar y rechazar tus documentos aquí. Para firmar con DNIe
            usa un dispositivo físico (iPhone o Android) con NFC.
          </Text>
        </View>
      )}

      <View className="flex-row gap-2">
        <View className="flex-1">
          <NButton
            variant={scope === 'pending' ? 'primary' : 'outline'}
            onPress={() => setScope('pending')}
          >
            <NUiText>
              {scope === 'pending' ? `Por firmar (${total})` : 'Por firmar'}
            </NUiText>
          </NButton>
        </View>
        <View className="flex-1">
          <NButton
            variant={scope === 'history' ? 'primary' : 'outline'}
            onPress={() => setScope('history')}
          >
            <NUiText>
              {scope === 'history' ? `Historial (${total})` : 'Historial'}
            </NUiText>
          </NButton>
        </View>
      </View>

      <NText
        value={search}
        onChange={setSearch}
        placeholder="Buscar por título o código..."
      />

      {error && (
        <View className="rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
          <Text className="font-poppins text-xs text-red-700 dark:text-red-200">
            {error}
          </Text>
        </View>
      )}

      {loading && !refreshing ? (
        <View className="flex-1 items-center justify-center py-10">
          <ActivityIndicator size="small" color="#002aff" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.SgdGuid}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          contentContainerClassName="gap-2.5 pb-6"
          ListEmptyComponent={
            <View className="items-center justify-center rounded-xl border border-border bg-card p-6">
              <Text className="font-poppins-medium text-sm text-foreground">
                {scope === 'pending'
                  ? 'No tienes documentos pendientes por firmar'
                  : 'Sin documentos en tu historial'}
              </Text>
              <Text className="mt-1 text-center font-poppins text-xs text-muted-foreground">
                Cuando te asignen un documento en Nova aparecerá aquí
                automáticamente.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isSigned = item.SgdStatus === SIGN_DOC_STATUS.Signed;
            const isRejected = item.SgdStatus === SIGN_DOC_STATUS.Rejected;
            return (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/sign-document-detail' as never,
                    params: { guid: item.SgdGuid },
                  })
                }
                className="rounded-xl border border-border bg-card p-3.5 active:opacity-80"
              >
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1">
                    <Text
                      className="font-poppins-semibold text-sm text-foreground"
                      numberOfLines={2}
                    >
                      {item.SgdTitle}
                    </Text>
                    <Text
                      className="mt-0.5 font-poppins text-xs text-muted-foreground"
                      numberOfLines={1}
                    >
                      {item.SgdOriginalName || 'Documento PDF'}
                    </Text>
                  </View>
                  {isSigned ? (
                    <CheckCircle2 size={18} color="#16a34a" />
                  ) : isRejected ? (
                    <XCircle size={18} color="#dc2626" />
                  ) : (
                    <Clock size={18} color="#d97706" />
                  )}
                </View>

                <View className="mt-2.5 flex-row flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  <Text className="font-poppins-medium text-xs text-foreground">
                    {item.SgdStatusName || 'Pendiente'}
                    {item.MySignerOrder ? ` · Turno ${item.MySignerOrder}` : ''}
                  </Text>
                  <Text className="font-poppins text-xs text-muted-foreground">
                    Vence: {formatDate(item.SgdExpiresAt)}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}
