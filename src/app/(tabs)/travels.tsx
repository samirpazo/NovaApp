import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Eye,
  FileText,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Truck,
  Upload,
  User,
  XCircle,
} from 'lucide-react-native';
import { DateTime } from 'luxon';
import * as React from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { useAuthStore } from '@/auth/store';
import {
  NButton,
  NDate,
  NFormPanel,
  NSwitch,
  NText,
  NTextarea,
} from '@/components/forms';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import type {
  OagTravelMobileField,
  OagTravelMobileLot,
} from '@/contracts/operationsagr/OagMobileTravel';
import {
  getMobileFieldTravels,
  registerMobileTravelGuide,
  uploadMobileTravelQr,
} from '@/features/operationsagr/travels/service';
import { getApiErrorMessage } from '@/lib/api';
import type { PickedFile } from '@/lib/fileService';
import {
  openManagedFileDocument,
  type ManagedFileKind,
} from '@/lib/managedFileViewer';
import { formatters } from '@/lib/formatter';
import { decodeQrFromPickedImage } from '@/lib/senasaQrDecoder';
import {
  parseAndValidateSenasaQr,
  type SenasaQrParseResult,
} from '@/lib/senasaQrParser';
import { cn } from '@/lib/utils';

type StatusFilter = 'all' | 'pending' | 'complete';

type GuideDraft = {
  tvlId: number;
  enrollment: string;
  lot: OagTravelMobileLot;
  series: string;
  correlative: string;
  grossWeightKg: string;
  observation: string;
  isProvisional: boolean;
  file: PickedFile | null;
  xmlFile: PickedFile | null;
  cdrFile: PickedFile | null;
};

function splitGuideNumber(guide: string): {
  series: string;
  correlative: string;
} {
  const clean = guide.trim().toUpperCase();
  if (!clean) return { series: '', correlative: '' };
  const [series = '', correlative = ''] = clean.split('-', 2);
  return { series, correlative };
}

type QrDraft = {
  tvlId: number;
  enrollment: string;
  lot: OagTravelMobileLot;
  file: PickedFile | null;
  decoding: boolean;
  decodeError: string | null;
  parseResult: SenasaQrParseResult | null;
};

function isLotComplete(lot: OagTravelMobileLot): boolean {
  return Boolean(lot.TviShippingGuide.trim()) && Boolean(lot.TviQrFilID);
}

function isTravelComplete(travel: OagTravelMobileField): boolean {
  return travel.Lots.length > 0 && travel.Lots.every(isLotComplete);
}

function formatLotQuantity(lot: OagTravelMobileLot): string {
  const unit = lot.TypeChargeDescription?.trim();
  return `${lot.TviQuantity} ${unit || 'env.'}`;
}

function getCurrentWeekRange(): { startDate: string; endDate: string } {
  const now = DateTime.local();
  const monday = now.startOf('week');
  const sunday = monday.plus({ days: 6 });
  return {
    startDate: monday.toISODate()!,
    endDate: sunday.toISODate()!,
  };
}

export default function TravelsScreen() {
  const userId = useAuthStore((state) => state.Session?.User.UsrID ?? 0);
  const weekRange = React.useMemo(() => getCurrentWeekRange(), []);

  const [travels, setTravels] = React.useState<OagTravelMobileField[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] =
    React.useState<StatusFilter>('pending');
  const [search, setSearch] = React.useState('');
  const [dateFrom, setDateFrom] = React.useState(weekRange.startDate);
  const [dateTo, setDateTo] = React.useState(weekRange.endDate);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  const activeDateFilterCount = (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);

  const [guideDraft, setGuideDraft] = React.useState<GuideDraft | null>(null);
  const [qrDraft, setQrDraft] = React.useState<QrDraft | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [openingFileId, setOpeningFileId] = React.useState<number | null>(null);

  const openManagedFile = React.useCallback(
    async (fileId: number, fileName: string, kind: ManagedFileKind) => {
      if (!userId || fileId <= 0) return;
      setOpeningFileId(fileId);
      try {
        await openManagedFileDocument({ fileId, userId, fileName, kind });
      } catch (err) {
        toast.error(getApiErrorMessage(err));
      } finally {
        setOpeningFileId(null);
      }
    },
    [userId],
  );

  const loadTravels = React.useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!userId) return;
      if (opts?.silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const list = await getMobileFieldTravels(userId, {
          startDate: dateFrom || undefined,
          endDate: dateTo || undefined,
          onlyMine: true,
        });
        setTravels(list);
      } catch (err) {
        setError(getApiErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [dateFrom, dateTo, userId],
  );

  useFocusEffect(
    React.useCallback(() => {
      void loadTravels();
    }, [loadTravels]),
  );

  const counts = React.useMemo(() => {
    const complete = travels.filter(isTravelComplete).length;
    return {
      all: travels.length,
      pending: travels.length - complete,
      complete,
    };
  }, [travels]);

  const filteredTravels = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return travels.filter((travel) => {
      const complete = isTravelComplete(travel);
      if (statusFilter === 'pending' && complete) return false;
      if (statusFilter === 'complete' && !complete) return false;
      if (!term) return true;
      const hay = [
        String(travel.TvlID),
        travel.Enrollment,
        travel.DriverName,
        ...travel.Lots.flatMap((lot) => [
          lot.FrfName,
          lot.PlfName,
          lot.CltDescription,
          lot.VrtDescription,
          lot.TviShippingGuide,
        ]),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
  }, [search, statusFilter, travels]);

  const pickFile = React.useCallback(
    async (types: string[]): Promise<PickedFile | null> => {
      const result = await DocumentPicker.getDocumentAsync({
        type: types,
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return null;
      const asset = result.assets[0];
      return {
        uri: asset.uri,
        name: asset.name || 'archivo',
        mimeType: asset.mimeType,
        file: asset.file,
      };
    },
    [],
  );

  const handleSaveGuide = React.useCallback(async () => {
    if (!guideDraft || !userId) return;
    if (!guideDraft.series.trim() || !guideDraft.correlative.trim()) {
      toast.error('Ingrese la serie y el número correlativo de la guía.');
      return;
    }
    const weight = Number(guideDraft.grossWeightKg);
    if (!Number.isFinite(weight) || weight <= 0) {
      toast.error('Ingrese un peso bruto (KG) mayor a 0.');
      return;
    }
    if (!guideDraft.file && !guideDraft.lot.TviShippingGuideFilID) {
      toast.error('Adjunte el documento (PDF o imagen) de la guía.');
      return;
    }
    setSaving(true);
    try {
      await registerMobileTravelGuide({
        userId,
        tvlId: guideDraft.tvlId,
        tviId: guideDraft.lot.TviID,
        series: guideDraft.series,
        correlative: guideDraft.correlative,
        grossWeightKg: weight,
        observation: guideDraft.observation,
        isProvisional: guideDraft.isProvisional,
        file: guideDraft.file,
        existingFileId: guideDraft.lot.TviShippingGuideFilID ?? null,
        xmlFile: guideDraft.xmlFile,
        existingXmlFileId: guideDraft.lot.TviShippingGuideXmlFilID ?? null,
        cdrFile: guideDraft.cdrFile,
        existingCdrFileId: guideDraft.lot.TviShippingGuideCdrFilID ?? null,
      });
      toast.success(
        guideDraft.isProvisional
          ? 'Guía provisional registrada.'
          : 'Guía de remisión registrada.',
      );
      setGuideDraft(null);
      await loadTravels({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }, [guideDraft, loadTravels, userId]);

  const handlePickQrImage = React.useCallback(async () => {
    if (!qrDraft) return;
    const picked = await pickFile(['image/*']);
    if (!picked) return;

    setQrDraft((prev) =>
      prev
        ? {
            ...prev,
            file: picked,
            decoding: true,
            decodeError: null,
            parseResult: null,
          }
        : null,
    );

    try {
      const rawContent = await decodeQrFromPickedImage(picked);
      const result = parseAndValidateSenasaQr(rawContent, {
        plfCodSenasa: qrDraft.lot.PlfCodeSenasa,
        enrollment: qrDraft.enrollment,
        quantity: qrDraft.lot.TviQuantity,
      });
      setQrDraft((prev) =>
        prev
          ? {
              ...prev,
              decoding: false,
              decodeError: result.isValid ? null : result.errorMessage,
              parseResult: result,
            }
          : null,
      );
    } catch (err) {
      setQrDraft((prev) =>
        prev
          ? {
              ...prev,
              decoding: false,
              decodeError:
                err instanceof Error
                  ? err.message
                  : 'No se pudo leer el código QR.',
              parseResult: null,
            }
          : null,
      );
    }
  }, [pickFile, qrDraft]);

  const handleUploadQr = React.useCallback(async () => {
    if (!qrDraft || !userId) return;
    if (!qrDraft.file) {
      toast.error('Seleccione una imagen del código QR SENASA.');
      return;
    }
    if (!qrDraft.parseResult?.isValid) {
      toast.error(
        qrDraft.decodeError ||
          'El código QR SENASA no coincide con los datos del traslado.',
      );
      return;
    }
    setSaving(true);
    try {
      await uploadMobileTravelQr({
        userId,
        tvlId: qrDraft.tvlId,
        tviId: qrDraft.lot.TviID,
        file: qrDraft.file,
      });
      toast.success('QR SENASA cargado correctamente.');
      setQrDraft(null);
      await loadTravels({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }, [loadTravels, qrDraft, userId]);

  if (guideDraft) {
    return (
      <ScrollView
        className="flex-1 py-3"
        contentContainerClassName="pb-8"
        keyboardShouldPersistTaps="handled"
      >
        <NFormPanel
          title={`Guía · Traslado #${guideDraft.tvlId} (${guideDraft.enrollment || 'S/P'})`}
          description={`${guideDraft.lot.FrfName} · ${guideDraft.lot.PlfName} (${formatLotQuantity(guideDraft.lot)})`}
          onClose={() => setGuideDraft(null)}
          footer={
            <View className="flex-1 flex-row justify-end gap-2">
              <NButton
                variant="outline"
                onPress={() => setGuideDraft(null)}
                disabled={saving}
              >
                <Text>Cancelar</Text>
              </NButton>
              <NButton
                onPress={() => void handleSaveGuide()}
                isLoading={saving}
                disabled={
                  !guideDraft.file && !guideDraft.lot.TviShippingGuideFilID
                }
              >
                <Text>Guardar guía</Text>
              </NButton>
            </View>
          }
        >
          <NSwitch
            label="Guía provisional (24h / sierra, reemplazable por definitiva)"
            value={guideDraft.isProvisional}
            onValueChange={(value) =>
              setGuideDraft((prev) =>
                prev ? { ...prev, isProvisional: value } : null,
              )
            }
          />
          <View className="flex-row gap-2">
            <NText
              containerClassName="w-28"
              label="Serie"
              placeholder="T002"
              uppercase
              noSpaces
              maxLength={4}
              required
              value={guideDraft.series}
              onChange={(value) =>
                setGuideDraft((prev) =>
                  prev ? { ...prev, series: value } : null,
                )
              }
            />
            <NText
              containerClassName="flex-1"
              label="Número correlativo"
              placeholder="00012345"
              number
              maxLength={8}
              required
              value={guideDraft.correlative}
              onChange={(value) =>
                setGuideDraft((prev) =>
                  prev ? { ...prev, correlative: value } : null,
                )
              }
            />
          </View>
          <NText
            label="Peso bruto (KG)"
            placeholder="Ej. 580"
            decimal
            required
            value={guideDraft.grossWeightKg}
            onChange={(value) =>
              setGuideDraft((prev) =>
                prev ? { ...prev, grossWeightKg: value } : null,
              )
            }
          />
          <View className="gap-1.5">
            <Text className="text-[11px] font-poppins-semibold text-foreground">
              Documento de guía (PDF / imagen) *
            </Text>
            <NButton
              variant="outline"
              className="h-auto min-h-9 justify-start py-2"
              onPress={async () => {
                const picked = await pickFile([
                  'application/pdf',
                  'image/*',
                ]);
                if (picked) {
                  setGuideDraft((prev) =>
                    prev ? { ...prev, file: picked } : null,
                  );
                }
              }}
            >
              <Upload
                size={14}
                className="shrink-0 text-foreground"
              />
              <Text className="flex-1 text-xs">
                {guideDraft.file
                  ? guideDraft.file.name
                  : guideDraft.lot.TviShippingGuideFilID
                    ? 'PDF adjunto guardado (toca para reemplazar)'
                    : 'Seleccionar PDF o foto *'}
              </Text>
            </NButton>
          </View>
          <View className="flex-row gap-2">
            <View className="flex-1 gap-1">
              <Text className="text-[11px] font-poppins-semibold text-muted-foreground">
                XML (opcional)
              </Text>
              <NButton
                variant="outline"
                size="sm"
                onPress={async () => {
                  const picked = await pickFile([
                    'text/xml',
                    'application/xml',
                    '*/*',
                  ]);
                  if (picked) {
                    setGuideDraft((prev) =>
                      prev ? { ...prev, xmlFile: picked } : null,
                    );
                  }
                }}
              >
                <Upload
                  size={12}
                  className="text-foreground"
                />
                <Text numberOfLines={1}>
                  {guideDraft.xmlFile
                    ? guideDraft.xmlFile.name
                    : guideDraft.lot.TviShippingGuideXmlFilID
                      ? 'XML guardado'
                      : 'Subir XML'}
                </Text>
              </NButton>
            </View>
            <View className="flex-1 gap-1">
              <Text className="text-[11px] font-poppins-semibold text-muted-foreground">
                CDR (opcional)
              </Text>
              <NButton
                variant="outline"
                size="sm"
                onPress={async () => {
                  const picked = await pickFile([
                    'application/zip',
                    'text/xml',
                    'application/xml',
                    '*/*',
                  ]);
                  if (picked) {
                    setGuideDraft((prev) =>
                      prev ? { ...prev, cdrFile: picked } : null,
                    );
                  }
                }}
              >
                <Upload
                  size={12}
                  className="text-foreground"
                />
                <Text numberOfLines={1}>
                  {guideDraft.cdrFile
                    ? guideDraft.cdrFile.name
                    : guideDraft.lot.TviShippingGuideCdrFilID
                      ? 'CDR guardado'
                      : 'Subir CDR'}
                </Text>
              </NButton>
            </View>
          </View>
          <NTextarea
            label="Observaciones"
            placeholder="Detalle opcional de la guía..."
            value={guideDraft.observation}
            onChange={(value) =>
              setGuideDraft((prev) =>
                prev ? { ...prev, observation: value } : null,
              )
            }
          />
        </NFormPanel>
      </ScrollView>
    );
  }

  if (qrDraft) {
    return (
      <ScrollView
        className="flex-1 py-3"
        contentContainerClassName="pb-8"
        keyboardShouldPersistTaps="handled"
      >
        <NFormPanel
          title={`QR SENASA · Traslado #${qrDraft.tvlId}`}
          description={`${qrDraft.lot.FrfName} · ${qrDraft.lot.PlfName}`}
          onClose={() => setQrDraft(null)}
          footer={
            <View className="flex-1 flex-row justify-end gap-2">
              <NButton
                variant="outline"
                onPress={() => setQrDraft(null)}
                disabled={saving}
              >
                <Text>Cancelar</Text>
              </NButton>
              <NButton
                onPress={() => void handleUploadQr()}
                isLoading={saving}
                disabled={
                  !qrDraft.file ||
                  qrDraft.decoding ||
                  !qrDraft.parseResult?.isValid
                }
              >
                <Text>Subir QR</Text>
              </NButton>
            </View>
          }
        >
          <View className="gap-1 rounded-md border border-border bg-muted/40 p-2.5">
            <Text className="text-[11px] text-muted-foreground">
              Cod. SENASA:{' '}
              <Text className="font-poppins-semibold text-foreground">
                {qrDraft.lot.PlfCodeSenasa || 'Sin código'}
              </Text>
            </Text>
            <Text className="text-[11px] text-muted-foreground">
              Placa:{' '}
              <Text className="font-poppins-semibold text-foreground">
                {qrDraft.enrollment || 'S/P'}
              </Text>
              {'   ·   '}
              Cantidad:{' '}
              <Text className="font-poppins-semibold text-foreground">
                {formatLotQuantity(qrDraft.lot)}
              </Text>
            </Text>
          </View>
          <View className="gap-1.5">
            <Text className="text-[11px] font-poppins-semibold text-foreground">
              Imagen del código QR SENASA
            </Text>
            <NButton
              variant="outline"
              onPress={() => void handlePickQrImage()}
              isLoading={qrDraft.decoding}
            >
              <QrCode
                size={14}
                className="text-foreground"
              />
              <Text>
                {qrDraft.decoding
                  ? 'Leyendo y validando QR...'
                  : qrDraft.file
                    ? qrDraft.file.name
                    : qrDraft.lot.TviQrFilID
                      ? 'Seleccionar nueva imagen QR'
                      : 'Seleccionar imagen QR'}
              </Text>
            </NButton>
          </View>
          {qrDraft.decodeError ? (
            <View className="flex-row items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5">
              <AlertTriangle
                size={14}
                className="mt-0.5 text-destructive"
              />
              <Text className="flex-1 text-[11px] text-destructive">
                {qrDraft.decodeError}
              </Text>
            </View>
          ) : null}
          {qrDraft.parseResult && qrDraft.parseResult.fields.length > 0 ? (
            <View className="gap-1.5 rounded-md border border-border bg-muted/25 p-2.5">
              <View className="flex-row items-center gap-1.5">
                {qrDraft.parseResult.isValid ? (
                  <CheckCircle2
                    size={13}
                    className="text-success"
                  />
                ) : (
                  <XCircle
                    size={13}
                    className="text-destructive"
                  />
                )}
                <Text className="text-[11px] font-poppins-semibold text-foreground">
                  {qrDraft.parseResult.isValid
                    ? 'Datos del QR validados correctamente'
                    : 'Se encontraron diferencias en el QR'}
                </Text>
              </View>
              {qrDraft.parseResult.fields.map((field, idx) => (
                <View
                  key={`${field.label}-${idx}`}
                  className="flex-row items-center justify-between gap-2 border-t border-border/50 pt-1"
                >
                  <Text className="text-[11px] text-muted-foreground">
                    {field.label}
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    <Text className="text-[11px] font-poppins-semibold text-foreground">
                      {field.value}
                    </Text>
                    {field.validation ? (
                      <Text
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-poppins-semibold',
                          field.validation.isValid
                            ? 'bg-success/15 text-success'
                            : 'bg-destructive/15 text-destructive',
                        )}
                      >
                        {field.validation.isValid ? 'OK' : 'No coincide'}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </NFormPanel>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-3 py-3 pb-4"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadTravels({ silent: true })}
        />
      }
      keyboardShouldPersistTaps="handled"
    >
      {/* Filtros rápidos tipo Visitas Técnicas */}
      <View className="flex-row gap-2">
        {(
          [
            { key: 'all', label: 'Todos', count: counts.all },
            { key: 'pending', label: 'Pendientes', count: counts.pending },
            { key: 'complete', label: 'Completos', count: counts.complete },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setStatusFilter(tab.key)}
              className={cn(
                'flex-1 flex-row items-center justify-between rounded-lg border px-2.5 py-2',
                active
                  ? 'border-primary bg-primary/10'
                  : 'border-border bg-card',
              )}
            >
              <Text
                className={cn(
                  'text-[11px]',
                  active
                    ? 'font-poppins-semibold text-primary'
                    : 'text-muted-foreground',
                )}
              >
                {tab.label}
              </Text>
              <Text
                className={cn(
                  'text-xs font-poppins-semibold',
                  active ? 'text-primary' : 'text-foreground',
                )}
              >
                {tab.count}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Cabecera de sección */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1">
          <Text className="font-poppins-semibold text-xs uppercase tracking-wider text-foreground">
            Mis Traslados y Guías
          </Text>
          <Text className="text-[10px] text-muted-foreground">
            {dateFrom && dateTo
              ? `${formatters.date(DateTime.fromISO(dateFrom))} al ${formatters.date(DateTime.fromISO(dateTo))}`
              : dateFrom
                ? `Desde ${formatters.date(DateTime.fromISO(dateFrom))}`
                : dateTo
                  ? `Hasta ${formatters.date(DateTime.fromISO(dateTo))}`
                  : 'Todas las fechas'}
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <View className="relative">
            <NButton
              variant={filtersOpen ? 'default' : 'outline'}
              size="icon"
              onPress={() => setFiltersOpen((prev) => !prev)}
              accessibilityLabel="Filtros de fecha"
            >
              <SlidersHorizontal
                size={14}
                className={filtersOpen ? 'text-white' : 'text-foreground'}
              />
            </NButton>
            {activeDateFilterCount > 0 ? (
              <View className="absolute -right-1 -top-1 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 py-0.5">
                <Text className="text-[9px] font-poppins-semibold leading-none text-white">
                  {activeDateFilterCount}
                </Text>
              </View>
            ) : null}
          </View>
          <NButton
            variant="outline"
            size="icon"
            onPress={() => void loadTravels({ silent: true })}
            accessibilityLabel="Actualizar traslados"
          >
            <RefreshCw
              size={14}
              className="text-foreground"
            />
          </NButton>
        </View>
      </View>

      {filtersOpen ? (
        <View className="gap-2.5 rounded-lg border border-border bg-card p-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-poppins-semibold uppercase tracking-wider text-muted-foreground">
              Filtros
            </Text>
            <Pressable
              onPress={() => {
                setDateFrom(weekRange.startDate);
                setDateTo(weekRange.endDate);
              }}
            >
              <Text className="text-[11px] font-poppins-semibold text-primary">
                Restablecer semana
              </Text>
            </Pressable>
          </View>
          <NDate
            label="Fecha inicio"
            value={dateFrom}
            onChange={setDateFrom}
            clearable
          />
          <NDate
            label="Fecha fin"
            value={dateTo}
            onChange={setDateTo}
            clearable
          />
        </View>
      ) : null}

      <NText
        placeholder="Buscar placa, conductor, fundo, lote o guía..."
        value={search}
        onChange={setSearch}
        clearable
        prefix={
          <Search
            size={14}
            className="text-muted-foreground"
          />
        }
      />

      {error ? (
        <View className="gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <Text className="text-xs text-destructive">{error}</Text>
          <NButton
            variant="outline"
            size="sm"
            onPress={() => void loadTravels()}
          >
            <Text>Reintentar</Text>
          </NButton>
        </View>
      ) : loading ? (
        <View className="items-center rounded-lg border border-border bg-card p-6">
          <Text className="text-xs text-muted-foreground">
            Cargando traslados...
          </Text>
        </View>
      ) : filteredTravels.length === 0 ? (
        <View className="items-center gap-2 rounded-lg border border-border bg-card p-6">
          <Truck
            size={22}
            className="text-muted-foreground"
          />
          <Text className="text-center text-xs text-muted-foreground">
            {search.trim()
              ? 'No se encontraron traslados con esa búsqueda.'
              : 'No tienes traslados asignados esta semana.'}
          </Text>
        </View>
      ) : (
        filteredTravels.map((travel) => {
          const complete = isTravelComplete(travel);
          return (
            <View
              key={travel.TvlID}
              className="gap-2.5 rounded-lg border border-border bg-card p-3"
            >
              {/* Encabezado del viaje */}
              <View className="flex-row items-center justify-between gap-2 border-b border-border pb-2">
                <View className="flex-row items-center gap-2">
                  <Text className="font-poppins-semibold text-xs text-primary">
                    #{travel.TvlID}
                  </Text>
                  <View className="flex-row items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5">
                    <Truck
                      size={12}
                      className="text-foreground"
                    />
                    <Text className="font-poppins-semibold text-xs text-foreground">
                      {travel.Enrollment || 'SIN PLACA'}
                    </Text>
                  </View>
                  {travel.TvlIsTransshipment && travel.TvlPreviousID ? (
                    <View className="flex-row items-center gap-1 rounded bg-warning/20 px-1.5 py-0.5">
                      <ArrowLeftRight
                        size={10}
                        className="text-warning"
                      />
                      <Text className="text-[10px] font-poppins-semibold text-warning">
                        #{travel.TvlPreviousID}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[10px] font-poppins-semibold',
                    complete
                      ? 'bg-success text-white'
                      : 'bg-warning text-zinc-950',
                  )}
                >
                  {travel.TvlStatusDescription || `Estado ${travel.TvlStatus}`}
                </Text>
              </View>

              {/* Conductor y fecha */}
              <View className="flex-row items-center justify-between gap-2">
                <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                  <User
                    size={12}
                    className="text-muted-foreground"
                  />
                  <Text
                    className="text-[11px] text-muted-foreground"
                    numberOfLines={1}
                  >
                    {travel.DriverName || 'Sin conductor'}
                  </Text>
                </View>
                <Text className="text-[11px] text-muted-foreground">
                  {formatters.date(
                    DateTime.fromISO(travel.TvlDate, { setZone: true }),
                  )}
                </Text>
              </View>

              {/* Lotes del traslado */}
              <View className="gap-2">
                {travel.Lots.map((lot) => {
                  const hasGuide = Boolean(lot.TviShippingGuide.trim());
                  const hasQr = Boolean(lot.TviQrFilID);
                  const isLockedByStatus = travel.TvlStatus >= 3;
                  const canEditGuide =
                    !isLockedByStatus && (!hasGuide || lot.TviIsProvisional);
                  const guideButtonLabel = !hasGuide
                    ? 'Adjuntar guía'
                    : lot.TviIsProvisional
                      ? 'Cambiar guía'
                      : 'Guía definitiva';
                  return (
                    <View
                      key={lot.TviID}
                      className="gap-2 rounded-md border border-border/80 bg-muted/25 p-2.5"
                    >
                      <View className="flex-row items-start justify-between gap-2">
                        <View className="min-w-0 flex-1">
                          <Text
                            className="font-poppins-semibold text-xs text-foreground"
                            numberOfLines={1}
                          >
                            {lot.FrfName || 'Sin fundo'} ·{' '}
                            {lot.PlfName || 'Sin lote'}
                          </Text>
                          <Text
                            className="text-[11px] text-muted-foreground"
                            numberOfLines={1}
                          >
                            {lot.CltDescription} {lot.VrtDescription} · Prog. #
                            {lot.ItsID}
                          </Text>
                        </View>
                        <Text className="font-poppins-semibold text-xs text-foreground">
                          {formatLotQuantity(lot)}
                        </Text>
                      </View>

                      {/* Estado de Guía, QR y acceso rápido a documentos */}
                      <View className="flex-row flex-wrap items-center gap-1.5">
                        <View
                          className={cn(
                            'flex-row items-center gap-1 rounded px-2 py-0.5',
                            hasGuide
                              ? lot.TviIsProvisional
                                ? 'bg-warning/20'
                                : 'bg-success/15'
                              : 'bg-muted',
                          )}
                        >
                          <FileText
                            size={11}
                            className={
                              hasGuide
                                ? lot.TviIsProvisional
                                  ? 'text-warning'
                                  : 'text-success'
                                : 'text-muted-foreground'
                            }
                          />
                          <Text className="text-[10px] font-poppins-semibold text-foreground">
                            {hasGuide
                              ? `${lot.TviShippingGuide}${lot.TviIsProvisional ? ' (Prov.)' : ''}`
                              : 'Sin guía'}
                          </Text>
                        </View>

                        <View
                          className={cn(
                            'flex-row items-center gap-1 rounded px-2 py-0.5',
                            hasQr ? 'bg-success/15' : 'bg-muted',
                          )}
                        >
                          {hasQr ? (
                            <CheckCircle2
                              size={11}
                              className="text-success"
                            />
                          ) : (
                            <QrCode
                              size={11}
                              className="text-muted-foreground"
                            />
                          )}
                          <Text className="text-[10px] font-poppins-semibold text-foreground">
                            {hasQr ? 'QR SENASA OK' : 'Sin QR'}
                          </Text>
                        </View>

                        {lot.TviShippingGuideFilID ? (
                          <Pressable
                            onPress={() =>
                              void openManagedFile(
                                lot.TviShippingGuideFilID!,
                                `Guia_${lot.TviShippingGuide || lot.TviID}.pdf`,
                                'pdf',
                              )
                            }
                            disabled={
                              openingFileId === lot.TviShippingGuideFilID
                            }
                            className="flex-row items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5"
                          >
                            <Eye
                              size={11}
                              className="text-primary"
                            />
                            <Text className="text-[10px] font-poppins-semibold text-primary">
                              {openingFileId === lot.TviShippingGuideFilID
                                ? 'Abriendo...'
                                : 'Ver PDF'}
                            </Text>
                          </Pressable>
                        ) : null}

                        {lot.TviShippingGuideXmlFilID ? (
                          <Pressable
                            onPress={() =>
                              void openManagedFile(
                                lot.TviShippingGuideXmlFilID!,
                                `Guia_${lot.TviShippingGuide || lot.TviID}.xml`,
                                'xml',
                              )
                            }
                            className="flex-row items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5"
                          >
                            <Eye
                              size={11}
                              className="text-foreground"
                            />
                            <Text className="text-[10px] font-poppins-semibold text-foreground">
                              XML
                            </Text>
                          </Pressable>
                        ) : null}

                        {lot.TviShippingGuideCdrFilID ? (
                          <Pressable
                            onPress={() =>
                              void openManagedFile(
                                lot.TviShippingGuideCdrFilID!,
                                `CDR_${lot.TviShippingGuide || lot.TviID}.zip`,
                                'cdr',
                              )
                            }
                            className="flex-row items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5"
                          >
                            <Eye
                              size={11}
                              className="text-foreground"
                            />
                            <Text className="text-[10px] font-poppins-semibold text-foreground">
                              CDR
                            </Text>
                          </Pressable>
                        ) : null}

                        {lot.TviQrFilID ? (
                          <Pressable
                            onPress={() =>
                              void openManagedFile(
                                lot.TviQrFilID!,
                                `QR_SENASA_${lot.TviID}.png`,
                                'image',
                              )
                            }
                            disabled={openingFileId === lot.TviQrFilID}
                            className="flex-row items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5"
                          >
                            <Eye
                              size={11}
                              className="text-primary"
                            />
                            <Text className="text-[10px] font-poppins-semibold text-primary">
                              {openingFileId === lot.TviQrFilID
                                ? 'Abriendo...'
                                : 'Ver QR'}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {/* 2 acciones simples (ocultas si el viaje ya llegó a garita o terminó) */}
                      {!isLockedByStatus ? (
                        <View className="flex-row gap-2">
                          <NButton
                            className="flex-1"
                            variant={hasGuide ? 'outline' : 'default'}
                            size="sm"
                            disabled={!canEditGuide}
                            onPress={() => {
                              if (!canEditGuide) return;
                              const { series, correlative } = splitGuideNumber(
                                lot.TviShippingGuide,
                              );
                              setGuideDraft({
                                tvlId: travel.TvlID,
                                enrollment: travel.Enrollment,
                                lot,
                                series,
                                correlative,
                                grossWeightKg: String(
                                  lot.TviQuantity > 0
                                    ? lot.TviQuantity
                                    : lot.ItsQuantity || '',
                                ),
                                observation: '',
                                isProvisional: lot.TviIsProvisional,
                                file: null,
                                xmlFile: null,
                                cdrFile: null,
                              });
                            }}
                          >
                            <FileText
                              size={13}
                              className={
                                hasGuide ? 'text-foreground' : 'text-white'
                              }
                            />
                            <Text numberOfLines={1} className="shrink">
                              {guideButtonLabel}
                            </Text>
                          </NButton>
                          <NButton
                            className="flex-1"
                            variant={hasQr ? 'outline' : 'default'}
                            size="sm"
                            onPress={() =>
                              setQrDraft({
                                tvlId: travel.TvlID,
                                enrollment: travel.Enrollment,
                                lot,
                                file: null,
                                decoding: false,
                                decodeError: null,
                                parseResult: null,
                              })
                            }
                          >
                            <QrCode
                              size={13}
                              className={
                                hasQr ? 'text-foreground' : 'text-white'
                              }
                            />
                            <Text numberOfLines={1} className="shrink">
                              {hasQr ? 'Cambiar QR' : 'Subir QR'}
                            </Text>
                          </NButton>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
