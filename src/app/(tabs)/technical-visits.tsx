import { assertLicenseWriteAllowed } from '@/licensing/service';
import { Q } from '@nozbe/watermelondb';
import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import { ClipboardEdit, Eye, UserCheck } from 'lucide-react-native';
import * as React from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { useAuthStore } from '@/auth/store';
import { NCrud, type NCrudColumn, type NCrudRow } from '@/components/crud';
import { NDate, NSelect, NSelectDefinition, NText } from '@/components/forms';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { SYNC_RESOURCES } from '@/contracts/sync';
import {
  getActiveDatabase,
  GenDefinitionDetailModel,
  OagCultiveModel,
  OagTechnicalVisitModel,
  OagTechnicalVisitScheduleModel,
  GenCampaignModel,
  OagFruitFarmModel,
  OagPlotFarmModel,
  OagVarietyModel,
} from '@/database';
import { DateTime } from 'luxon';
import { formatters } from '@/lib/formatter';
import { useSyncState } from '@/sync/state';
import { scheduledTechnicalVisit } from '@/lib/technical-visit-validation';
import { createTechnicalVisitTemporaryId } from '@/sync/technical-visit-temp-ids';

interface TechnicalVisitScheduleRow extends NCrudRow {
  TvsID: number;
  TvsScheduledDate: string;
  ResponsibleName: string | null;
  ProducerName: string | null;
  FrfName: string | null;
  PlfID: number;
  PlfName: string | null;
  CmpName: string | null;
  TvsObservation: string | null;
  VisitStatus: 'Sin registrar' | 'Registrado';
}

type ScheduleDraft = {
  PlfID: number | null;
  CmpID: number | null;
  TvsScheduledDate: string;
  TvsObservation: string;
  TvsVisitType: number;
  id?: string;
};

const columns: NCrudColumn<TechnicalVisitScheduleRow>[] = [
  {
    key: 'TvsID',
    title: 'Código',
    width: 86,
    align: 'center',
    format: (row) =>
      row.TvsID > 0 ? (
        <Text className="font-poppins-semibold text-xs text-foreground">
          #{row.TvsID}
        </Text>
      ) : (
        <Text className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-poppins-semibold text-muted-foreground">
          Local
        </Text>
      ),
  },
  {
    key: 'TvsScheduledDate',
    title: 'Fecha',
    width: 112,
    format: (row) =>
      formatters.date(
        DateTime.fromISO(row.TvsScheduledDate, { setZone: true }),
      ),
  },
  { key: 'PlfName', title: 'Lote', width: 170, flex: 1 },
  { key: 'FrfName', title: 'Fundo', width: 160, flex: 1 },
  { key: 'ProducerName', title: 'Productor', width: 180, flex: 1 },
  { key: 'CmpName', title: 'Campaña', width: 140, flex: 1 },
  {
    key: 'VisitStatus',
    title: 'Estado',
    width: 120,
    align: 'center',
    format: (row) => (
      <Text
        className={
          row.VisitStatus === 'Registrado'
            ? 'rounded-full bg-success px-3 py-1 text-[10px] font-poppins-semibold text-white'
            : 'rounded-full bg-warning px-3 py-1 text-[10px] font-poppins-semibold text-zinc-950'
        }
      >
        {row.VisitStatus}
      </Text>
    ),
  },
];

export default function TechnicalVisitsScreen() {
  const database = getActiveDatabase();
  const router = useRouter();
  const user = useAuthStore((state) => state.Session?.User);
  const [schedules, setSchedules] = React.useState<
    OagTechnicalVisitScheduleModel[]
  >([]);
  const [visits, setVisits] = React.useState<OagTechnicalVisitModel[]>([]);
  const defaultWeekRange = React.useMemo(() => {
    const monday = DateTime.local().startOf('week');
    return {
      from: monday.toISODate() ?? '',
      to: monday.plus({ days: 6 }).toISODate() ?? '',
    };
  }, []);
  const [dateFrom, setDateFrom] = React.useState(defaultWeekRange.from);
  const [dateTo, setDateTo] = React.useState(defaultWeekRange.to);
  const [visitStatus, setVisitStatus] = React.useState<
    'all' | 'pending' | 'registered'
  >('pending');
  const [campaigns, setCampaigns] = React.useState<GenCampaignModel[]>([]);
  const [plots, setPlots] = React.useState<OagPlotFarmModel[]>([]);
  const [farms, setFarms] = React.useState<OagFruitFarmModel[]>([]);
  const [cultives, setCultives] = React.useState<OagCultiveModel[]>([]);
  const [varieties, setVarieties] = React.useState<OagVarietyModel[]>([]);
  const [cropTypes, setCropTypes] = React.useState<GenDefinitionDetailModel[]>(
    [],
  );
  const [scheduleDraft, setScheduleDraft] =
    React.useState<ScheduleDraft | null>(null);
  const [scheduleError, setScheduleError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const personId = user?.PrsID ?? 0;
    const [
      scheduleRows,
      visitRows,
      campaignRows,
      plotRows,
      farmRows,
      cultiveRows,
      varietyRows,
      cropTypeRows,
    ] = await Promise.all([
      personId > 0
        ? database
            .get<OagTechnicalVisitScheduleModel>(
              SYNC_RESOURCES.OagTechnicalVisitSchedule,
            )
            .query(
              Q.where('SecStatus', true),
              Q.where('TvsResponsiblePrsID', personId),
              Q.sortBy('TvsID', Q.desc),
            )
            .fetch()
        : Promise.resolve([]),
      database
        .get<OagTechnicalVisitModel>(SYNC_RESOURCES.OagTechnicalVisit)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<GenCampaignModel>(SYNC_RESOURCES.GenCampaign)
        .query(Q.where('SecStatus', true), Q.sortBy('CmpName', Q.asc))
        .fetch(),
      database
        .get<OagPlotFarmModel>(SYNC_RESOURCES.OagPlotFarm)
        .query(Q.where('SecStatus', true), Q.sortBy('PlfName', Q.asc))
        .fetch(),
      database
        .get<OagFruitFarmModel>(SYNC_RESOURCES.OagFruitFarm)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagCultiveModel>(SYNC_RESOURCES.OagCultive)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagVarietyModel>(SYNC_RESOURCES.OagVariety)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<GenDefinitionDetailModel>(SYNC_RESOURCES.GenDefinitionDetail)
        .query(
          Q.where('SecStatus', true),
          Q.where('DedCode', 'OAG_TYPE_CROP'),
        )
        .fetch(),
    ]);
    setSchedules(scheduleRows);
    setVisits(visitRows);
    setCampaigns(campaignRows);
    setPlots(plotRows);
    setFarms(farmRows);
    setCultives(cultiveRows);
    setVarieties(varietyRows);
    setCropTypes(cropTypeRows);
  }, [user?.PrsID]);

  useFocusEffect(
    React.useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  const syncFinishedAt = useSyncState((state) => state.LastPull?.FinishedAt);
  React.useEffect(() => {
    void refresh();
  }, [refresh, syncFinishedAt]);

  const opening = React.useRef(false);
  const startVisit = async (schedule: OagTechnicalVisitScheduleModel) => {
    if (opening.current) return;
    opening.current = true;
    try {
      const localVisits = await database
        .get<OagTechnicalVisitModel>(SYNC_RESOURCES.OagTechnicalVisit)
        .query(Q.where('SecStatus', true), Q.where('TvsID', schedule.TvsID))
        .fetch();
      const expectedVisitId = schedule.TviID;
      const existing = scheduledTechnicalVisit(schedule, localVisits);
      if (existing) {
        router.push({
          pathname: '/technical-visit-detail',
          params: { id: existing.id },
        });
        return;
      }
      if (expectedVisitId != null && expectedVisitId > 0) {
        Alert.alert(
          'Visita pendiente de descargar',
          'Esta programación ya tiene una visita registrada. Sincroniza para descargarla antes de abrirla.',
        );
        return;
      }
      router.push({
        pathname: '/technical-visit-detail',
        params: { scheduleId: schedule.id },
      });
    } catch {
      Alert.alert(
        'No se pudo abrir la visita',
        'Revisa la sincronización y vuelve a intentarlo.',
      );
    } finally {
      opening.current = false;
    }
  };

  const rows: TechnicalVisitScheduleRow[] = schedules.map((schedule) => {
    const visit = scheduledTechnicalVisit(schedule, visits);
    const localPlot = plots.find((item) => item.PlfID === schedule.PlfID);
    const localFarm = localPlot
      ? farms.find((item) => item.FrfID === localPlot.FrfID)
      : undefined;
    return {
      id: schedule.id,
      syncStatus: schedule.syncStatus,
      TvsID: schedule.TvsID,
      TvsScheduledDate: schedule.TvsScheduledDate,
      ResponsibleName: schedule.ResponsibleName,
      ProducerName: schedule.ProducerName ?? localPlot?.ProducerName ?? null,
      FrfName: schedule.FrfName ?? localFarm?.FrfName ?? null,
      PlfID: schedule.PlfID,
      PlfName: schedule.PlfName ?? localPlot?.PlfName ?? null,
      CmpName: schedule.CmpName,
      TvsObservation: schedule.TvsObservation,
      VisitStatus:
        visit != null || (schedule.TviID ?? 0) > 0
          ? 'Registrado'
          : 'Sin registrar',
    };
  });

  const visitColumns: NCrudColumn<TechnicalVisitScheduleRow>[] = [
    ...columns,
    {
      key: 'id',
      title: 'Acción',
      width: 150,
      align: 'center',
      sortable: false,
      exportable: false,
      format: (row) => {
        const registered = row.VisitStatus === 'Registrado';
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${registered ? 'Ver visita' : 'Registrar visita'} de ${row.PlfName ?? 'lote'}`}
            className={`h-8 flex-row items-center justify-center gap-1.5 rounded-md px-3 ${
              registered ? 'border border-border bg-secondary' : 'bg-primary'
            }`}
            onPress={(event) => {
              event.stopPropagation();
              const schedule = schedules.find((item) => item.id === row.id);
              if (schedule) void startVisit(schedule);
            }}
          >
            {registered ? (
              <Eye
                size={14}
                className="text-secondary-foreground"
              />
            ) : (
              <ClipboardEdit
                size={14}
                className="text-primary-foreground"
              />
            )}
            <Text
              className={`font-poppins-semibold text-[11px] ${
                registered
                  ? 'text-secondary-foreground'
                  : 'text-primary-foreground'
              }`}
            >
              {registered ? 'Ver visita' : 'Registrar visita'}
            </Text>
          </Pressable>
        );
      },
    },
  ];

  const campaignOptions = campaigns.map((campaign) => ({
    text: campaign.CmpName,
    value: campaign.CmpID,
  }));
  const plotOptions = plots.map((plot) => ({
    text: `${plot.PlfName} · ${farms.find((farm) => farm.FrfID === plot.FrfID)?.FrfName ?? 'Fundo'}`,
    value: plot.PlfID,
  }));
  const updateDraft = (value: Partial<ScheduleDraft>) => {
    setScheduleError(null);
    setScheduleDraft((current) =>
      current ? { ...current, ...value } : current,
    );
  };
  const openNewSchedule = () => {
    setScheduleError(null);
    setScheduleDraft({
      PlfID: null,
      CmpID: null,
      TvsScheduledDate: DateTime.local().toISODate() ?? '',
      TvsObservation: '',
      TvsVisitType: 0,
    });
  };
  const openSchedule = (row: TechnicalVisitScheduleRow) => {
    setScheduleError(null);
    setScheduleDraft({
      id: row.id,
      PlfID: schedules.find((item) => item.id === row.id)?.PlfID ?? null,
      CmpID: schedules.find((item) => item.id === row.id)?.CmpID ?? null,
      TvsScheduledDate: row.TvsScheduledDate,
      TvsObservation: row.TvsObservation ?? '',
      TvsVisitType:
        schedules.find((item) => item.id === row.id)?.TvsVisitType ?? 0,
    });
  };
  const saveSchedule = async () => {
    const personId = user?.PrsID ?? 0;
    if (
      !scheduleDraft?.PlfID ||
      !scheduleDraft.CmpID ||
      !scheduleDraft.TvsScheduledDate ||
      !scheduleDraft.TvsVisitType ||
      personId <= 0
    ) {
      const msg =
        personId <= 0
          ? 'Tu usuario no tiene una persona vinculada para programar visitas.'
          : 'Selecciona lote, campaña, fecha y tipo de visita antes de guardar.';
      setScheduleError(msg);
      Alert.alert('Completa la programación', msg);
      return false;
    }
    const plot = plots.find((item) => item.PlfID === scheduleDraft.PlfID);
    const campaign = campaigns.find(
      (item) => item.CmpID === scheduleDraft.CmpID,
    );
    if (!plot || !campaign) {
      Alert.alert(
        'Catálogos no disponibles',
        'Sincroniza los datos base de visitas técnicas y vuelve a intentarlo.',
      );
      return false;
    }
    const now = DateTime.utc().toISO() ?? '';
    const ownerId = user?.UsrID ?? 0;
    const farm = farms.find((item) => item.FrfID === plot.FrfID) ?? null;
    const variety = varieties.find((item) => item.VrtID === plot.VrtID) ?? null;
    const cultive = cultives.find((item) => item.CltID === plot.CltID) ?? null;
    const cropType =
      cropTypes.find((item) => item.DedValue === plot.TypeCrop) ?? null;
    const existing = scheduleDraft.id
      ? (schedules.find((item) => item.id === scheduleDraft.id) ?? null)
      : null;
    await assertLicenseWriteAllowed();
    await database.write(async () => {
      if (existing) {
        await existing.update((record) => {
          record.PlfID = plot.PlfID;
          record.CmpID = campaign.CmpID;
          record.TvsScheduledDate = scheduleDraft.TvsScheduledDate;
          record.TvsResponsiblePrsID = personId;
          record.TvsObservation = scheduleDraft.TvsObservation || null;
          record.TvsVisitType = scheduleDraft.TvsVisitType;
          record.PlfName = plot.PlfName;
          record.FrfName = farm?.FrfName ?? null;
          record.FrfAddress = farm?.FrfAddress ?? null;
          record.ZonDescription = farm?.ZonDescription ?? null;
          record.SzoDescription = farm?.SzoDescription ?? null;
          record.ProducerName = plot.ProducerName ?? null;
          record.VrtDescription = variety?.VrtDescription ?? null;
          record.CltDescription = cultive?.CltDescription ?? null;
          record.TypeCropDescription = cropType?.DedDescription ?? null;
          record.CmpName = campaign.CmpName;
          record.ResponsibleName = user?.FullName ?? user?.UsrName ?? null;
          record.UpdateUserId = ownerId;
          record.UpdateDate = now;
        });
      } else {
        const syncId = randomUUID();
        await database
          .get<OagTechnicalVisitScheduleModel>(
            SYNC_RESOURCES.OagTechnicalVisitSchedule,
          )
          .create((record) => {
            record._raw.id = syncId;
            record.SyncId = syncId;
            record.SyncVersion = '';
            record.SecStatus = true;
            record.CreateUserId = ownerId;
            record.UpdateUserId = ownerId;
            record.DeleteUserId = null;
            record.CreateDate = now;
            record.UpdateDate = now;
            record.DeleteDate = null;
            record.TvsID = createTechnicalVisitTemporaryId();
            record.PlfID = plot.PlfID;
            record.CmpID = campaign.CmpID;
            record.TvsScheduledDate = scheduleDraft.TvsScheduledDate;
            record.TvsResponsiblePrsID = personId;
            record.TvsVisitType = scheduleDraft.TvsVisitType;
            record.TvsObservation = scheduleDraft.TvsObservation || null;
            record.PlfName = plot.PlfName;
            record.FrfName = farm?.FrfName ?? null;
            record.FrfAddress = farm?.FrfAddress ?? null;
            record.ZonDescription = farm?.ZonDescription ?? null;
            record.SzoDescription = farm?.SzoDescription ?? null;
            record.CmpName = campaign.CmpName;
            record.ProducerName = plot.ProducerName ?? null;
            record.VrtDescription = variety?.VrtDescription ?? null;
            record.CltDescription = cultive?.CltDescription ?? null;
            record.TypeCropDescription = cropType?.DedDescription ?? null;
            record.ResponsibleName = user?.FullName ?? user?.UsrName ?? null;
          });
      }
    });
    setScheduleDraft(null);
    await refresh();
    toast.success(
      existing
        ? 'Programación actualizada localmente'
        : 'Programación guardada localmente',
    );
    return true;
  };
  const removeSchedule = async (row: TechnicalVisitScheduleRow) => {
    const schedule = schedules.find((item) => item.id === row.id);
    if (!schedule) return;
    const visit = visits.find(
      (item) => item.TvsID === schedule.TvsID && item.SecStatus,
    );
    if (visit)
      throw new Error(
        'No se puede eliminar una programación que ya tiene una visita.',
      );
    await assertLicenseWriteAllowed();
    await database.write(async () => {
      if (schedule.syncStatus === 'created')
        await schedule.destroyPermanently();
      else await schedule.markAsDeleted();
    });
    await refresh();
    toast.success('Programación eliminada localmente');
  };

  const filteredRows = rows.filter((row) => {
    const scheduledAt = DateTime.fromISO(row.TvsScheduledDate, {
      setZone: true,
    });
    const from = dateFrom
      ? DateTime.fromISO(dateFrom, { setZone: true }).startOf('day')
      : null;
    const to = dateTo
      ? DateTime.fromISO(dateTo, { setZone: true }).endOf('day')
      : null;
    return (
      (!from || scheduledAt >= from) &&
      (!to || scheduledAt <= to) &&
      (visitStatus === 'all' ||
        (visitStatus === 'registered' && row.VisitStatus === 'Registrado') ||
        (visitStatus === 'pending' && row.VisitStatus === 'Sin registrar'))
    );
  });

  const totalCount = rows.length;
  const pendingCount = rows.filter(
    (row) => row.VisitStatus === 'Sin registrar',
  ).length;
  const registeredCount = rows.filter(
    (row) => row.VisitStatus === 'Registrado',
  ).length;

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-3 py-3 pb-4"
    >
      {!scheduleDraft ? (
        <View className="gap-2">
          <View className="flex-row gap-2">
            {(
              [
                { key: 'all', label: 'Todas', count: totalCount },
                { key: 'pending', label: 'Pendientes', count: pendingCount },
                {
                  key: 'registered',
                  label: 'Registradas',
                  count: registeredCount,
                },
              ] as const
            ).map((chip) => {
              const active = visitStatus === chip.key;
              return (
                <Pressable
                  key={chip.key}
                  onPress={() => setVisitStatus(chip.key)}
                  className={`flex-1 flex-row items-center justify-between rounded-lg border px-2.5 py-2 ${
                    active
                      ? 'border-primary bg-primary/15'
                      : 'border-border bg-card'
                  }`}
                >
                  <Text
                    className={`text-[11px] ${
                      active
                        ? 'font-poppins-semibold text-primary'
                        : 'text-muted-foreground'
                    }`}
                  >
                    {chip.label}
                  </Text>
                  <Text
                    className={`font-poppins-semibold text-xs ${
                      active ? 'text-primary' : 'text-foreground'
                    }`}
                  >
                    {chip.count}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <NCrud
        title="Programación de visitas técnicas"
        offline={{ resource: SYNC_RESOURCES.OagTechnicalVisitSchedule }}
        add
        edit
        remove
        authorization={{ optCode: 'OAG_TECHNICAL_VISIT' }}
        onAdd={openNewSchedule}
        onEdit={openSchedule}
        onDelete={removeSchedule}
        form={{
          addTitle: 'Nueva programación de visitas técnicas',
          editTitle: 'Editar programación de visitas técnicas',
          description:
            'Guarda la programación en este dispositivo para sincronizarla después.',
          submitLabel: 'Guardar localmente',
          onClose: () => setScheduleDraft(null),
          onSubmit: saveSchedule,
          render: () =>
            scheduleDraft ? (
              <View className="gap-3">
                <NSelect
                  label="Lote"
                  items={plotOptions}
                  value={scheduleDraft.PlfID}
                  onChange={(value) =>
                    updateDraft({ PlfID: value == null ? null : Number(value) })
                  }
                  placeholder="Seleccionar lote..."
                  searchable
                  required
                />
                <NSelect
                  label="Campaña"
                  items={campaignOptions}
                  value={scheduleDraft.CmpID}
                  onChange={(value) =>
                    updateDraft({ CmpID: value == null ? null : Number(value) })
                  }
                  placeholder="Seleccionar campaña..."
                  searchable
                  required
                />
                <NDate
                  label="Fecha"
                  value={scheduleDraft.TvsScheduledDate}
                  onChange={(value) => updateDraft({ TvsScheduledDate: value })}
                  required
                />
                <NSelectDefinition
                  defCode="OAG_TECHNICAL_VISIT_TYPE"
                  label="Tipo de Visita"
                  value={scheduleDraft.TvsVisitType || null}
                  onChange={(value) =>
                    updateDraft({ TvsVisitType: Number(value) || 0 })
                  }
                  placeholder="Seleccionar tipo de visita..."
                  required
                />
                <View className="flex-row items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <UserCheck
                    size={15}
                    className="text-primary"
                  />
                  <View className="min-w-0 flex-1">
                    <Text className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Ingeniero de Campo
                    </Text>
                    <Text
                      className="text-xs font-poppins-semibold"
                      numberOfLines={1}
                    >
                      {user?.FullName || user?.UsrName || 'Usuario actual'}
                    </Text>
                  </View>
                </View>
                <NText
                  label="Observación"
                  value={scheduleDraft.TvsObservation}
                  onChange={(value) => updateDraft({ TvsObservation: value })}
                  multiline
                  numberOfLines={3}
                />
                {scheduleError ? (
                  <Text
                    className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    role="alert"
                  >
                    {scheduleError}
                  </Text>
                ) : null}
                {!plotOptions.length || !campaignOptions.length ? (
                  <Text className="text-xs text-warning">
                    Faltan lotes o campañas descargados. Sincroniza los datos
                    base para completar la programación.
                  </Text>
                ) : null}
              </View>
            ) : null,
        }}
        rows={filteredRows}
        columns={visitColumns}
        search={false}
        selectionMode="single"
        extraFilters={
          <View className="gap-3 md:flex-row">
            <NDate
              label="Fecha inicio"
              value={dateFrom || null}
              onChange={setDateFrom}
              clearable
              containerClassName="flex-1"
            />
            <NDate
              label="Fecha fin"
              value={dateTo || null}
              onChange={setDateTo}
              clearable
              containerClassName="flex-1"
            />
            <NSelectDefinition
              label="Estado visita"
              defCode="OAG_TECHNICAL_VISIT_FILTER_STATUS"
              itemText="DedDescription"
              itemValue="DedAbbreviation"
              value={visitStatus}
              onChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'pending' ||
                  value === 'registered'
                )
                  setVisitStatus(value);
              }}
              containerClassName="flex-1"
            />
          </View>
        }
        filterActiveCount={
          [dateFrom, dateTo, visitStatus !== 'all' ? visitStatus : ''].filter(
            Boolean,
          ).length
        }
        onResetFilters={() => {
          setDateFrom('');
          setDateTo('');
          setVisitStatus('all');
        }}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => void refresh()}
        className="items-center py-2"
      >
        <Text className="text-sm text-muted-foreground">
          Actualizar lista local
        </Text>
      </Pressable>
    </ScrollView>
  );
}
