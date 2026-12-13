import { assertLicenseWriteAllowed } from '@/licensing/service';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { DateTime } from 'luxon';
import * as React from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { technicalVisitLocation } from '@/lib/technical-visit-location';
import { createTechnicalVisitDraft } from '@/lib/technical-visit-draft';
import * as DocumentPicker from 'expo-document-picker';

import { useAuthStore } from '@/auth/store';
import { NButton } from '@/components/forms/NButton';
import { NText } from '@/components/forms/NText';
import { NTextarea } from '@/components/forms/NTextarea';
import { NDate } from '@/components/forms/NDate';
import { NSignature } from '@/components/forms/NSignature';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { NSwitch } from '@/components/forms/NSwitch';
import { NSelect } from '@/components/forms/NSelect';
import { Q } from '@nozbe/watermelondb';
import { SYNC_RESOURCES } from '@/contracts/sync';
import {
  getActiveDatabase,
  getActiveIdentityKey,
  GenDefinitionDetailModel,
  GenDefinitionModel,
  OagCultiveModel,
  OagFarmSuppliesModel,
  OagFarmSuppliesTargetModel,
  OagFruitFarmModel,
  OagObjectiveCultiveModel,
  OagObjectiveModel,
  OagPlotFarmModel,
  OagTechnicalVisitModel,
  OagTechnicalVisitScheduleModel,
  OagVarietyModel,
  OagWaterSourceModel,
} from '@/database';
import { persistAccountFile } from '@/lib/account-files';
import { randomUUID } from 'expo-crypto';
import { formatters } from '@/lib/formatter';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  MapPin,
  MapPinned,
  Save,
  Sprout,
  ArrowLeft,
  X,
} from 'lucide-react-native';
import { Image } from 'expo-image';
import { loadManagedImage } from '@/lib/managed-image';
import { useSyncState } from '@/sync/state';
import { createTechnicalVisitTemporaryId } from '@/sync/technical-visit-temp-ids';
import {
  TechnicalVisitSections,
  VisitSectionHeading,
} from '@/components/operationsagr/TechnicalVisitSections';
import {
  TechnicalVisitApplicationModal,
  type ApplicationHeaderDraft,
  type ApplicationDetailDraft,
} from '@/components/operationsagr/TechnicalVisitApplicationModal';
import {
  TechnicalVisitActivityModal,
  TechnicalVisitCulturalActivityModal,
  TechnicalVisitEvidenceModal,
  TechnicalVisitRecommendationModal,
} from '@/components/operationsagr/TechnicalVisitModals';
import {
  parseTechnicalVisitSnapshot,
  previousTechnicalVisitRows,
  validateTechnicalVisitSectionRow,
  validateTechnicalVisitSnapshot,
  type TechnicalVisitSectionKey,
  type TechnicalVisitSnapshot,
  type TechnicalVisitSnapshotRow,
} from '@/lib/technical-visit-validation';

type SectionKey = TechnicalVisitSectionKey;
type SectionField = {
  key: string;
  label: string;
  kind?: 'number' | 'decimal' | 'boolean' | 'datetime';
  required?: boolean;
  definitionCode?: string;
};
type SectionDefinition = {
  key: SectionKey;
  label: string;
  id: string;
  fields: SectionField[];
};

function normalizeSnapshot(
  snapshot: TechnicalVisitSnapshot,
  currentVisitId: number,
): TechnicalVisitSnapshot {
  const diagnoses = snapshot.Diagnoses.map((row) => {
    const { PlgID, ...currentRow } = row;
    return {
      ...currentRow,
      ...(currentRow.ObjID == null && PlgID != null ? { ObjID: PlgID } : {}),
    };
  });
  const visitDate = String(snapshot.Visit.TviPerformedDate ?? '');
  const previousRecommendations = previousTechnicalVisitRows(
    snapshot.PreviousRecommendations,
    currentVisitId,
    visitDate,
  );
  const previousCulturalActivities = previousTechnicalVisitRows(
    snapshot.PreviousCulturalActivities,
    currentVisitId,
    visitDate,
  );
  if (!DateTime.fromISO(visitDate, { setZone: true }).isValid) {
    return {
      ...snapshot,
      Diagnoses: diagnoses,
      PreviousRecommendations: previousRecommendations,
      PreviousCulturalActivities: previousCulturalActivities,
    };
  }
  const recommendationIds = new Set(
    previousRecommendations.map((row) => Number(row.TvrID)),
  );
  const culturalActivityIds = new Set(
    previousCulturalActivities.map((row) => Number(row.TcaID)),
  );
  return {
    ...snapshot,
    Diagnoses: diagnoses,
    PreviousRecommendations: previousRecommendations,
    PreviousCulturalActivities: previousCulturalActivities,
    RecommendationFollowUps: snapshot.RecommendationFollowUps.filter(
      (row) =>
        row.SecStatus === false || recommendationIds.has(Number(row.TvrID)),
    ),
    CulturalActivityFollowUps: snapshot.CulturalActivityFollowUps.filter(
      (row) =>
        row.SecStatus === false || culturalActivityIds.has(Number(row.TcaID)),
    ),
  };
}

const editableSections: SectionDefinition[] = [
  {
    key: 'Evidences',
    label: 'Evidencia',
    id: 'TveID',
    fields: [{ key: 'TveDescription', label: 'Descripción de la evidencia' }],
  },
  {
    key: 'Applications',
    label: 'Aplicaciones',
    id: 'TapID',
    fields: [
      {
        key: 'TapApplicationMode',
        label: 'Modo de aplicación',
        kind: 'number',
        definitionCode: 'OAG_FIELD_APPLICATION_MODE',
      },
      {
        key: 'TapStartDateTime',
        label: 'Inicio',
        kind: 'datetime',
        required: true,
      },
      { key: 'TapEndDateTime', label: 'Fin', kind: 'datetime', required: true },
      { key: 'TapWaterLiters', label: 'Agua (litros)', kind: 'decimal' },
      { key: 'TapFuelExpense', label: 'Combustible', kind: 'decimal' },
      {
        key: 'TapAppliedHectares',
        label: 'Hectáreas aplicadas',
        kind: 'decimal',
      },
      { key: 'TapAppliedPlants', label: 'Plantas aplicadas', kind: 'decimal' },
      { key: 'TapGeneralObservation', label: 'Observación' },
    ],
  },
  {
    key: 'ApplicationDetails',
    label: 'Productos aplicados',
    id: 'TadID',
    fields: [
      {
        key: 'TapID',
        label: 'ID de aplicación',
        kind: 'number',
        required: true,
      },
      { key: 'TadFrsID', label: 'ID de insumo', kind: 'number' },
      { key: 'TadFstID', label: 'ID de objetivo', kind: 'number' },
      {
        key: 'TadProductDescription',
        label: 'Producto o insumo',
        required: true,
      },
      {
        key: 'TadApplicationType',
        label: 'Tipo de aplicación',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_APPLICATION_TYPE',
      },
      { key: 'TadDose', label: 'Dosis', kind: 'decimal' },
      {
        key: 'TadDoseUnit',
        label: 'Unidad de dosis',
        kind: 'number',
        definitionCode: 'OAG_DOSE_UNIT',
      },
      { key: 'TadQuantity', label: 'Cantidad', kind: 'decimal' },
      {
        key: 'TadQuantityUnit',
        label: 'Unidad de cantidad',
        kind: 'number',
        definitionCode: 'OAG_APPLICATION_QUANTITY_UNIT',
      },
      {
        key: 'TadIsObservation',
        label: 'Es solo observación',
        kind: 'boolean',
      },
      { key: 'TadObservation', label: 'Observación' },
    ],
  },
  {
    key: 'Diagnoses',
    label: 'Diagnósticos',
    id: 'TvdID',
    fields: [
      {
        key: 'TvdCategory',
        label: 'Categoría',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_TECHNICAL_DIAGNOSIS_CATEGORY',
      },
      { key: 'ObjID', label: 'ID de objetivo agronómico', kind: 'number' },
      { key: 'FrsID', label: 'ID de insumo relacionado', kind: 'number' },
      {
        key: 'TvdPlantOrgan',
        label: 'Órgano de la planta',
        kind: 'number',
        definitionCode: 'OAG_PLANT_ORGAN',
      },
      {
        key: 'TvdIncidencePercentage',
        label: 'Incidencia (%)',
        kind: 'decimal',
      },
      { key: 'TvdItemDescription', label: 'Descripción del hallazgo' },
      { key: 'TvdObservation', label: 'Observación' },
    ],
  },
  {
    key: 'Phenology',
    label: 'Fenología',
    id: 'TphID',
    fields: [
      {
        key: 'TphStage',
        label: 'Etapa fenológica',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_PHENOLOGICAL_STAGE',
      },
      {
        key: 'TphPercentage',
        label: 'Porcentaje (%)',
        kind: 'decimal',
        required: true,
      },
    ],
  },
  {
    key: 'Activities',
    label: 'Labores de campo',
    id: 'TvaID',
    fields: [
      {
        key: 'TvaActivityType',
        label: 'Tipo de labor',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_VISIT_CULTURAL_ACTIVITY',
      },
      {
        key: 'TvaIrrigationType',
        label: 'Tipo de riego',
        kind: 'number',
        definitionCode: 'OAG_IRRIGATION_TYPE',
      },
      { key: 'OwsID', label: 'ID de fuente de agua', kind: 'number' },
      {
        key: 'TvaIrrigationSystem',
        label: 'Sistema de riego',
        kind: 'number',
        definitionCode: 'OAG_IRRIGATION_SYSTEM',
      },
      {
        key: 'TvaFuelType',
        label: 'Tipo de combustible',
        kind: 'number',
        definitionCode: 'OAG_FUEL_TYPE',
      },
      { key: 'TvaPrunedTreeCount', label: 'Árboles podados', kind: 'number' },
      {
        key: 'TvaWeedingType',
        label: 'Tipo de deshierbo',
        kind: 'number',
        definitionCode: 'OAG_WEEDING_TYPE',
      },
      {
        key: 'TvaTrapType',
        label: 'Tipo de trampa',
        kind: 'number',
        definitionCode: 'OAG_TRAP_TYPE',
      },
      { key: 'TvaTrapCount', label: 'Cantidad de trampas', kind: 'number' },
      { key: 'TvaStartDate', label: 'Inicio', kind: 'datetime' },
      { key: 'TvaEndDate', label: 'Fin', kind: 'datetime' },
      { key: 'TvaWaterVolume', label: 'Volumen de agua', kind: 'decimal' },
      {
        key: 'TvaWaterVolumeUnit',
        label: 'Unidad de volumen',
        kind: 'number',
        definitionCode: 'OAG_WATER_VOLUME_UNIT',
      },
      { key: 'TvaFlowRate', label: 'Caudal', kind: 'decimal' },
      {
        key: 'TvaFlowRateUnit',
        label: 'Unidad de caudal',
        kind: 'number',
        definitionCode: 'OAG_WATER_FLOW_UNIT',
      },
      { key: 'TvaDuration', label: 'Duración', kind: 'decimal' },
      {
        key: 'TvaDurationUnit',
        label: 'Unidad de duración',
        kind: 'number',
        definitionCode: 'OAG_DURATION_UNIT',
      },
      { key: 'TvaObservation', label: 'Observación' },
    ],
  },
  {
    key: 'Recommendations',
    label: 'Recomendaciones',
    id: 'TvrID',
    fields: [
      {
        key: 'TvrRecommendationType',
        label: 'Tipo de recomendación',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_RECOMMENDATION_TYPE',
      },
      { key: 'TvrObjective', label: 'Objetivo' },
      { key: 'FstID', label: 'ID de objetivo de insumo', kind: 'number' },
      { key: 'FrsID', label: 'ID de insumo', kind: 'number' },
      { key: 'TvrProductDescription', label: 'Producto recomendado' },
      { key: 'TvrDose', label: 'Dosis', kind: 'decimal' },
      {
        key: 'TvrDoseUnit',
        label: 'Unidad de dosis',
        kind: 'number',
        definitionCode: 'OAG_DOSE_UNIT',
      },
      { key: 'TvrSortOrder', label: 'Orden', kind: 'number' },
      { key: 'TvrInstruction', label: 'Instrucción' },
    ],
  },
  {
    key: 'RecommendationFollowUps',
    label: 'Seguimiento de recomendaciones',
    id: 'TrfID',
    fields: [
      {
        key: 'TvrID',
        label: 'ID de recomendación',
        kind: 'number',
        required: true,
      },
      {
        key: 'TrfStatus',
        label: 'Estado',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_RECOMMENDATION_FOLLOW_UP_STATUS',
      },
      { key: 'TrfObservation', label: 'Observación' },
    ],
  },
  {
    key: 'CulturalActivities',
    label: 'Actividades culturales',
    id: 'TcaID',
    fields: [
      {
        key: 'TcaActivityType',
        label: 'Tipo de actividad',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_VISIT_CULTURAL_ACTIVITY',
      },
      { key: 'TcaIsCompleted', label: 'Completada', kind: 'boolean' },
      { key: 'TcaStartDate', label: 'Inicio', kind: 'datetime' },
      { key: 'TcaEndDate', label: 'Fin', kind: 'datetime' },
      { key: 'TcaObservation', label: 'Observación' },
    ],
  },
  {
    key: 'CulturalActivityFollowUps',
    label: 'Seguimiento cultural',
    id: 'TcfID',
    fields: [
      {
        key: 'TcaID',
        label: 'ID de actividad cultural',
        kind: 'number',
        required: true,
      },
      {
        key: 'TcfStatus',
        label: 'Estado',
        kind: 'number',
        required: true,
        definitionCode: 'OAG_RECOMMENDATION_FOLLOW_UP_STATUS',
      },
      { key: 'TcfObservation', label: 'Observación' },
    ],
  },
];

export default function TechnicalVisitDetailScreen() {
  const database = getActiveDatabase();
  const accountIdentityKey = getActiveIdentityKey();
  const { id, scheduleId } = useLocalSearchParams<{
    id?: string;
    scheduleId?: string;
  }>();
  const router = useRouter();
  const userId = useAuthStore((state) => state.Session?.User.UsrID ?? 0);
  const [model, setModel] = React.useState<Pick<
    OagTechnicalVisitModel,
    'id' | 'TviID' | 'TvsID' | 'TviDocumentNumber' | 'TviDocumentSeries'
  > | null>(null);
  const [schedule, setSchedule] =
    React.useState<OagTechnicalVisitScheduleModel | null>(null);
  const [snapshot, setSnapshot] = React.useState<TechnicalVisitSnapshot | null>(
    null,
  );
  const [date, setDate] = React.useState('');
  const [latitude, setLatitude] = React.useState('');
  const [longitude, setLongitude] = React.useState('');
  const [observation, setObservation] = React.useState('');
  const [locationAttempt, setLocationAttempt] = React.useState(0);
  const [locationError, setLocationError] = React.useState<string | null>(null);
  const [locationDismissed, setLocationDismissed] = React.useState(false);
  const [lotInfoOpen, setLotInfoOpen] = React.useState(false);
  const [locating, setLocating] = React.useState(false);
  const draftRef = React.useRef<TechnicalVisitSnapshot | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [draftDirty, setDraftDirty] = React.useState(false);
  const draftDirtyRef = React.useRef(false);
  const [saveFeedback, setSaveFeedback] = React.useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [activeSection, setActiveSection] =
    React.useState<SectionDefinition | null>(null);
  const [editingRow, setEditingRow] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [sectionValues, setSectionValues] = React.useState<
    Record<string, string | boolean>
  >({});
  const [definitionOptions, setDefinitionOptions] = React.useState<
    Record<string, { label: string; value: number }[]>
  >({});
  const [catalogOptions, setCatalogOptions] = React.useState<{
    supplies: { label: string; value: number; description?: string }[];
    targets: {
      label: string;
      value: number;
      FrsID: number;
      ObjID: number;
      CltID: number;
      FstMinDose?: number | null;
      FstMaxDose?: number | null;
      objectiveName?: string;
    }[];
    objectives: { label: string; value: number; ObjType?: number }[];
    waterSources: { label: string; value: number }[];
  }>({ supplies: [], targets: [], objectives: [], waterSources: [] });
  const [plotCropId, setPlotCropId] = React.useState<number | null>(null);
  const [plotHectares, setPlotHectares] = React.useState<number | null>(null);
  const [applicationModalVisible, setApplicationModalVisible] =
    React.useState(false);
  const [editingApplication, setEditingApplication] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [activityModalVisible, setActivityModalVisible] = React.useState(false);
  const [editingActivity, setEditingActivity] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [recommendationModalVisible, setRecommendationModalVisible] =
    React.useState(false);
  const [editingRecommendation, setEditingRecommendation] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [culturalModalVisible, setCulturalModalVisible] = React.useState(false);
  const [editingCultural, setEditingCultural] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [evidenceModalVisible, setEvidenceModalVisible] = React.useState(false);
  const [editingEvidence, setEditingEvidence] =
    React.useState<TechnicalVisitSnapshotRow | null>(null);
  const [installationCommentTarget, setInstallationCommentTarget] =
    React.useState<{
      option: { label: string; value: number };
      observation: string;
    } | null>(null);
  const markDraftDirty = () => {
    draftDirtyRef.current = true;
    setDraftDirty(true);
    setSaveFeedback(null);
  };
  const applicationOptions = React.useMemo(
    () =>
      (snapshot?.Applications ?? [])
        .filter((row) => row.SecStatus !== false)
        .map((row) => ({
          label: `#${String(row.TapID)} · ${row.TapStartDateTime ? formatters.datetime(String(row.TapStartDateTime)) : 'Sin fecha'}`,
          value: Number(row.TapID),
        }))
        .filter((item) => Number.isFinite(item.value)),
    [snapshot],
  );
  const previousRecommendationOptions = React.useMemo(
    () =>
      (snapshot?.PreviousRecommendations ?? [])
        .filter((row) => row.SecStatus !== false)
        .map((row) => ({
          label: `#${String(row.TvrID)} · ${String(row.TvrProductDescription || row.TvrObjective || 'Recomendación')}`,
          value: Number(row.TvrID),
        }))
        .filter((item) => Number.isFinite(item.value)),
    [snapshot],
  );
  const previousCulturalActivityOptions = React.useMemo(
    () =>
      (snapshot?.PreviousCulturalActivities ?? [])
        .filter((row) => row.SecStatus !== false)
        .map((row) => ({
          label: `#${String(row.TcaID)} · Actividad cultural anterior`,
          value: Number(row.TcaID),
        }))
        .filter((item) => Number.isFinite(item.value)),
    [snapshot],
  );

  React.useEffect(() => {
    void Promise.all([
      database
        .get<GenDefinitionModel>('GenDefinition')
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<GenDefinitionDetailModel>('GenDefinitionDetail')
        .query(Q.where('SecStatus', true))
        .fetch(),
    ])
      .then(([definitions, details]) => {
        const codes = new Map(
          definitions.map((definition) => [
            definition.DefID,
            definition.DefCode,
          ]),
        );
        const options: Record<string, { label: string; value: number }[]> = {};
        for (const detail of details) {
          const code = detail.DedCode || codes.get(detail.DefID);
          if (!code) continue;
          (options[code] ??= []).push({
            label: detail.DedDescription,
            value: detail.DedValue,
          });
        }
        setDefinitionOptions(options);
      })
      .catch(() => setDefinitionOptions({}));
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void Promise.all([
      database
        .get<OagFarmSuppliesModel>(SYNC_RESOURCES.OagFarmSupplies)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagFarmSuppliesTargetModel>(SYNC_RESOURCES.OagFarmSuppliesTarget)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagObjectiveModel>(SYNC_RESOURCES.OagObjective)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagObjectiveCultiveModel>(SYNC_RESOURCES.OagObjectiveCultive)
        .query(Q.where('SecStatus', true))
        .fetch(),
      database
        .get<OagWaterSourceModel>(SYNC_RESOURCES.OagWaterSource)
        .query(Q.where('SecStatus', true))
        .fetch(),
    ])
      .then(
        ([supplies, targets, objectives, objectiveCultives, waterSources]) => {
          if (cancelled) return;
          const objectiveNames = new Map(
            objectives.map((objective) => [
              objective.ObjID,
              objective.ObjDescription,
            ]),
          );
          setCatalogOptions({
            supplies: supplies.map((item) => {
              const ingredient = item.FrsActiveIngredientName
                ? ` - ${item.FrsActiveIngredientName}`
                : '';
              const code = item.FrsCode ? ` (${item.FrsCode})` : '';
              return {
                label: `${item.FrsDescription}${ingredient}${code}`,
                value: item.FrsID,
                description: item.FrsDescription,
              };
            }),
            targets: targets.map((item) => {
              const objName = objectiveNames.get(item.ObjID) ?? 'Objetivo';
              const doseRange = [item.FstMinDose, item.FstMaxDose]
                .filter((d) => d != null)
                .join('–');
              return {
                label: `${objName} · dosis ${doseRange || 'sin rango'}`,
                value: item.FstID,
                FrsID: item.FrsID,
                ObjID: item.ObjID,
                CltID: item.CltID,
                FstMinDose: item.FstMinDose,
                FstMaxDose: item.FstMaxDose,
                objectiveName: objName,
              };
            }),
            objectives: objectives
              .filter(
                (objective) =>
                  !plotCropId ||
                  objectiveCultives.some(
                    (relation) =>
                      relation.CltID === plotCropId &&
                      relation.ObjID === objective.ObjID,
                  ) ||
                  targets.some(
                    (target) =>
                      target.CltID === plotCropId &&
                      target.ObjID === objective.ObjID,
                  ),
              )
              .map((item) => ({
                label: item.ObjDescription,
                value: item.ObjID,
                ObjType: item.ObjType,
              })),
            waterSources: waterSources
              .filter((item) => item.PlfID === schedule?.PlfID)
              .map((item) => ({ label: item.OwsName, value: item.OwsID })),
          });
        },
      )
      .catch(() =>
        setCatalogOptions({
          supplies: [],
          targets: [],
          objectives: [],
          waterSources: [],
        }),
      );
    return () => {
      cancelled = true;
    };
  }, [plotCropId, schedule?.PlfID]);

  const [lotMeta, setLotMeta] = React.useState<{
    PlfName?: string | null;
    VrtDescription?: string | null;
    CltDescription?: string | null;
    TypeCropDescription?: string | null;
    ProducerName?: string | null;
    FrfName?: string | null;
    FrfAddress?: string | null;
    ZonDescription?: string | null;
    SzoDescription?: string | null;
    PlfHectares?: number | null;
  }>({});
  React.useEffect(() => {
    let cancelled = false;
    const plotId = schedule?.PlfID;
    if (!plotId) {
      setPlotCropId(null);
      setPlotHectares(null);
      setLotMeta({});
      return;
    }
    void database
      .get<OagPlotFarmModel>(SYNC_RESOURCES.OagPlotFarm)
      .query(Q.where('SecStatus', true), Q.where('PlfID', plotId))
      .fetch()
      .then(async (plots) => {
        const plot = plots[0];
        if (!plot) {
          if (!cancelled) {
            setPlotCropId(null);
            setPlotHectares(null);
            setLotMeta({});
          }
          return;
        }
        const [farms, cultives, varieties, cropTypes] = await Promise.all([
          database
            .get<OagFruitFarmModel>(SYNC_RESOURCES.OagFruitFarm)
            .query(Q.where('SecStatus', true), Q.where('FrfID', plot.FrfID))
            .fetch(),
          plot.CltID
            ? database
                .get<OagCultiveModel>(SYNC_RESOURCES.OagCultive)
                .query(Q.where('SecStatus', true), Q.where('CltID', plot.CltID))
                .fetch()
            : Promise.resolve([]),
          plot.VrtID
            ? database
                .get<OagVarietyModel>(SYNC_RESOURCES.OagVariety)
                .query(Q.where('SecStatus', true), Q.where('VrtID', plot.VrtID))
                .fetch()
            : Promise.resolve([]),
          plot.TypeCrop
            ? database
                .get<GenDefinitionDetailModel>(
                  SYNC_RESOURCES.GenDefinitionDetail,
                )
                .query(
                  Q.where('SecStatus', true),
                  Q.where('DedCode', 'OAG_TYPE_CROP'),
                  Q.where('DedValue', plot.TypeCrop),
                )
                .fetch()
            : Promise.resolve([]),
        ]);
        if (!cancelled) {
          const farm = farms[0];
          setPlotCropId(plot.CltID ?? null);
          setPlotHectares(plot.PlfHectares ?? null);
          setLotMeta({
            PlfName: plot.PlfName,
            VrtDescription: varieties[0]?.VrtDescription ?? null,
            CltDescription: cultives[0]?.CltDescription ?? null,
            TypeCropDescription: cropTypes[0]?.DedDescription ?? null,
            ProducerName: plot.ProducerName ?? null,
            FrfName: farm?.FrfName ?? null,
            FrfAddress: farm?.FrfAddress ?? null,
            ZonDescription: farm?.ZonDescription ?? null,
            SzoDescription: farm?.SzoDescription ?? null,
            PlfHectares: plot.PlfHectares ?? null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPlotCropId(null);
          setPlotHectares(null);
          setLotMeta({});
        }
      });
    return () => {
      cancelled = true;
    };
  }, [schedule?.PlfID]);

  const [signaturePreview, setSignaturePreview] = React.useState<string | null>(
    null,
  );
  const signatureFileId = Number(snapshot?.Visit.TviSignatureFilID) || 0;
  React.useEffect(() => {
    let cancelled = false;
    setSignaturePreview(null);
    if (signatureFileId > 0) {
      void loadManagedImage(signatureFileId)
        .then((uri) => {
          if (!cancelled) setSignaturePreview(uri);
        })
        .catch(() => {
          /* The registered signature remains valid when its preview is unavailable. */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [signatureFileId]);

  const syncFinishedAt = useSyncState((state) => state.LastPull?.FinishedAt);
  const hydratedFields = React.useRef<{
    id: string;
    date: string;
    latitude: string;
    longitude: string;
    observation: string;
  } | null>(null);

  const loadVisit = React.useCallback(
    async (isCancelled: () => boolean) => {
      if (!id && !scheduleId) return;
      try {
        if (!id && scheduleId) {
          const source = await database
            .get<OagTechnicalVisitScheduleModel>(
              SYNC_RESOURCES.OagTechnicalVisitSchedule,
            )
            .find(scheduleId);
          if (!source.SecStatus) {
            Alert.alert(
              'Visita no disponible',
              'La programación está inactiva.',
            );
            return;
          }
          if (isCancelled() || draftDirtyRef.current) return;
          const draft =
            draftRef.current ?? createTechnicalVisitDraft(source.TvsID, userId);
          draftRef.current = draft;
          setModel({
            id: String(draft.Visit.SyncId),
            TviID: Number(draft.Visit.TviID),
            TvsID: source.TvsID,
            TviDocumentNumber: null,
            TviDocumentSeries: null,
          });
          setSchedule(source);
          setSnapshot(draft);
          setDate(String(draft.Visit.TviPerformedDate));
          return;
        }
        if (!id) return;
        const record = await database
          .get<OagTechnicalVisitModel>(SYNC_RESOURCES.OagTechnicalVisit)
          .find(id);
        const normalized = normalizeSnapshot(
          parseTechnicalVisitSnapshot(record.Snapshot),
          record.TviID,
        );
        const schedules = await database
          .get<OagTechnicalVisitScheduleModel>(
            SYNC_RESOURCES.OagTechnicalVisitSchedule,
          )
          .query(Q.where('TvsID', record.TvsID), Q.where('SecStatus', true))
          .fetch();
        if (isCancelled() || draftDirtyRef.current) return;
        setModel(record);
        setSnapshot(normalized);
        setDraftDirty(false);
        setSchedule(schedules[0] ?? null);
        const nextFields = {
          id: record.id,
          date: String(
            normalized.Visit.TviPerformedDate ?? record.TviPerformedDate,
          ),
          latitude:
            normalized.Visit.TviLatitude == null
              ? ''
              : String(normalized.Visit.TviLatitude),
          longitude:
            normalized.Visit.TviLongitude == null
              ? ''
              : String(normalized.Visit.TviLongitude),
          observation: String(normalized.Visit.TviObservation ?? ''),
        };
        const previous = hydratedFields.current;
        const reset = previous?.id !== record.id;
        setDate((current) =>
          reset || current === previous?.date ? nextFields.date : current,
        );
        setLatitude((current) =>
          reset || current === previous?.latitude
            ? nextFields.latitude
            : current,
        );
        setLongitude((current) =>
          reset || current === previous?.longitude
            ? nextFields.longitude
            : current,
        );
        setObservation((current) =>
          reset || current === previous?.observation
            ? nextFields.observation
            : current,
        );
        hydratedFields.current = nextFields;
      } catch {
        if (!isCancelled())
          Alert.alert(
            'Visita no disponible',
            'No se encontró el borrador local.',
          );
      }
    },
    [database, id, scheduleId, userId],
  );

  useFocusEffect(
    React.useCallback(() => {
      let cancelled = false;
      void loadVisit(() => cancelled);
      return () => {
        cancelled = true;
      };
    }, [loadVisit]),
  );

  React.useEffect(() => {
    if (!syncFinishedAt) return;
    let cancelled = false;
    void loadVisit(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadVisit, syncFinishedAt]);

  React.useEffect(() => {
    if (id || !scheduleId) return;
    let cancelled = false;
    setLocating(true);
    setLocationError(null);
    void technicalVisitLocation()
      .then((position) => {
        if (cancelled) return;
        setLatitude(String(position.coords.latitude));
        setLongitude(String(position.coords.longitude));
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setLocationError(
            error instanceof Error
              ? error.message
              : 'No se pudo obtener la ubicación.',
          );
      })
      .finally(() => {
        if (!cancelled) setLocating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, scheduleId, locationAttempt]);

  const save = async () => {
    if (!model || !snapshot || saving || locating) return;
    setSaveFeedback(null);
    const parsedDate = DateTime.fromISO(date.trim(), { setZone: true });
    const lat = latitude.trim() ? Number(latitude) : null;
    const lon = longitude.trim() ? Number(longitude) : null;
    if (
      !parsedDate.isValid ||
      (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
      (lon !== null && (!Number.isFinite(lon) || lon < -180 || lon > 180))
    ) {
      setSaveFeedback({
        message: 'Revisa la fecha y las coordenadas.',
        error: true,
      });
      return;
    }
    const now = DateTime.utc().toISO() ?? '';
    const next: TechnicalVisitSnapshot = {
      ...snapshot,
      Visit: {
        ...snapshot.Visit,
        TviPerformedDate: parsedDate.toUTC().toISO(),
        TviLatitude: lat,
        TviLongitude: lon,
        TviObservation: observation.trim() || null,
        UpdateUserId: userId,
        UpdateDate: now,
      },
    };
    const validationError = validateTechnicalVisitSnapshot(next);
    if (validationError) {
      setSaveFeedback({ message: validationError, error: true });
      toast.error(validationError);
      return;
    }
    setSaving(true);
    let saved = false;
    try {
      let snapshotToSave = next;
      const pendingSignature = next.PendingSignatureFile;
      if (pendingSignature)
        snapshotToSave = {
          ...next,
          PendingSignatureFile: await persistAccountFile(
            pendingSignature,
            accountIdentityKey,
          ),
        };
      await assertLicenseWriteAllowed();
      await database.write(async () => {
        const collection = database.get<OagTechnicalVisitModel>(
          SYNC_RESOURCES.OagTechnicalVisit,
        );
        const assign = (record: OagTechnicalVisitModel) => {
          record.TviPerformedDate = String(next.Visit.TviPerformedDate);
          record.TviLatitude = lat;
          record.TviLongitude = lon;
          record.TviObservation = observation.trim() || null;
          record.UpdateUserId = userId;
          record.UpdateDate = now;
          record.Snapshot = JSON.stringify(snapshotToSave);
        };
        if (id) {
          const record = await collection.find(id);
          await record.update(assign);
        } else {
          const existing = await collection
            .query(Q.where('SecStatus', true), Q.where('TvsID', model.TvsID))
            .fetch();
          if (existing.length || (schedule?.TviID ?? 0) > 0)
            throw new Error(
              'Esta programación ya tiene una visita. Vuelve al listado para abrirla.',
            );
          await collection.create((record) => {
            record._raw.id = model.id;
            record.SyncId = model.id;
            record.SyncVersion = '';
            record.SecStatus = true;
            record.CreateUserId = userId;
            record.CreateDate = String(next.Visit.CreateDate);
            record.DeleteUserId = null;
            record.DeleteDate = null;
            record.TviID = model.TviID;
            record.TvsID = model.TvsID;
            record.TviDocumentSeries = null;
            record.TviDocumentNumber = null;
            record.TviSignatureFilID = null;
            assign(record);
          });
        }
      });
      draftDirtyRef.current = false;
      setDraftDirty(false);
      saved = true;
      toast.success('Visita guardada en este dispositivo');
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'No se pudieron guardar los cambios.';
      setSaveFeedback({
        message: errorMessage,
        error: true,
      });
      toast.error(errorMessage);
    } finally {
      setSaving(false);
    }
    if (saved) router.replace('/technical-visits');
  };

  const chooseImage = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'image/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled) return null;
    const asset = result.assets[0];
    return {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType,
      file: asset.file,
    };
  };

  const saveSignature = async (file: {
    uri: string;
    name: string;
    mimeType?: string | null;
  }) => {
    if (!model || !snapshot) return;
    const next = {
      ...snapshot,
      PendingSignatureFile: await persistAccountFile(file, accountIdentityKey),
    };
    setSnapshot(next);
    markDraftDirty();
    toast.success('Firma lista · presiona Guardar cambios para confirmar');
    setSaveFeedback({
      message:
        'Firma lista. Se guardará junto con la visita al presionar Guardar cambios.',
      error: false,
    });
  };

  const attachEvidence = async () => {
    if (!model || !snapshot) return;
    const file = await chooseImage();
    if (!file) return;
    const accountFile = await persistAccountFile(file, accountIdentityKey);
    const now = DateTime.utc().toISO() ?? '';
    const ownerId = userId;
    const primaryId = createTechnicalVisitTemporaryId();
    const evidence = {
      SyncId: randomUUID(),
      SyncVersion: '',
      SecStatus: true,
      CreateUserId: ownerId,
      UpdateUserId: ownerId,
      DeleteUserId: null,
      CreateDate: now,
      UpdateDate: now,
      DeleteDate: null,
      TveID: primaryId,
      TviID: model.TviID,
      TveFilID: 0,
      TveDescription: file.name,
      PendingFile: accountFile,
    };
    const next = { ...snapshot, Evidences: [...snapshot.Evidences, evidence] };
    setSnapshot(next);
    markDraftDirty();
    setSaveFeedback({
      message:
        'Evidencia agregada al borrador. Presiona Guardar cambios para conservar la visita.',
      error: false,
    });
  };

  const openSectionRow = (
    definition: SectionDefinition,
    row?: Record<string, unknown>,
  ) => {
    const initial = Object.fromEntries(
      definition.fields.map((field) => [
        field.key,
        field.kind === 'boolean'
          ? Boolean(row?.[field.key])
          : row?.[field.key] == null
            ? ''
            : String(row[field.key]),
      ]),
    ) as Record<string, string | boolean>;
    if (!row && definition.key === 'Applications') {
      const start = DateTime.now().startOf('minute');
      initial.TapStartDateTime = start.toISO() ?? '';
      initial.TapEndDateTime = start.plus({ hours: 1 }).toISO() ?? '';
    }
    if (!row && definition.key === 'ApplicationDetails') {
      const first = snapshot?.Applications.find(
        (item) => item.SecStatus !== false,
      );
      if (first?.TapID != null) initial.TapID = String(first.TapID);
    }
    if (!row && definition.key === 'RecommendationFollowUps') {
      const first = snapshot?.PreviousRecommendations.find(
        (item) => item.SecStatus !== false,
      );
      if (first?.TvrID != null) initial.TvrID = String(first.TvrID);
    }
    if (!row && definition.key === 'CulturalActivityFollowUps') {
      const first = snapshot?.PreviousCulturalActivities.find(
        (item) => item.SecStatus !== false,
      );
      if (first?.TcaID != null) initial.TcaID = String(first.TcaID);
    }
    setSectionValues(initial);
    setEditingRow(row ?? null);
    setActiveSection(definition);
  };

  const openSection = (
    key: SectionKey,
    row?: TechnicalVisitSnapshotRow,
    parent?: TechnicalVisitSnapshotRow,
  ) => {
    if (key === 'Applications') {
      setEditingApplication(row ?? null);
      setApplicationModalVisible(true);
      return;
    }
    if (key === 'Activities') {
      setEditingActivity(row ?? null);
      setActivityModalVisible(true);
      return;
    }
    if (key === 'Recommendations') {
      setEditingRecommendation(row ?? null);
      setRecommendationModalVisible(true);
      return;
    }
    if (key === 'CulturalActivities') {
      setEditingCultural(row ?? null);
      setCulturalModalVisible(true);
      return;
    }
    if (key === 'Evidences') {
      setEditingEvidence(row ?? null);
      setEvidenceModalVisible(true);
      return;
    }
    if (key === 'ApplicationDetails') {
      const app =
        parent ??
        (snapshot?.Applications as TechnicalVisitSnapshotRow[])?.find(
          (a) => Number(a.TapID) === Number(row?.TapID),
        );
      if (app) {
        setEditingApplication(app);
        setApplicationModalVisible(true);
        return;
      }
    }
    const definition = editableSections.find((item) => item.key === key);
    if (!definition) return;
    openSectionRow(definition, row);
    if (parent) {
      const relation =
        key === 'ApplicationDetails'
          ? 'TapID'
          : key === 'RecommendationFollowUps'
            ? 'TvrID'
            : 'TcaID';
      setSectionValues((current) => ({
        ...current,
        [relation]: String(parent[relation]),
      }));
    }
  };

  const handleSaveApplicationModal = (
    headerDraft: ApplicationHeaderDraft,
    detailsDraft: ApplicationDetailDraft[],
  ) => {
    if (!model || !snapshot) return;

    const parseNum = (val: string | number | null | undefined) => {
      if (val == null) return null;
      if (typeof val === 'number') return Number.isFinite(val) ? val : null;
      const trimmed = String(val).trim();
      if (!trimmed) return null;
      const num = Number(trimmed.replace(',', '.'));
      return Number.isFinite(num) ? num : null;
    };

    const now = DateTime.utc().toISO() ?? '';
    const startAt = DateTime.fromISO(headerDraft.TapStartDateTime, {
      setZone: true,
    });
    const endAt = DateTime.fromISO(headerDraft.TapEndDateTime, {
      setZone: true,
    });

    const isEdit = Boolean(editingApplication);
    const applicationId = isEdit
      ? Number(editingApplication!.TapID)
      : createTechnicalVisitTemporaryId();

    const applicationBase = editingApplication ?? {
      SyncId: randomUUID(),
      SyncVersion: '',
      SecStatus: true,
      CreateUserId: userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: now,
      UpdateDate: now,
      DeleteDate: null,
    };

    const nextApplication: TechnicalVisitSnapshotRow = {
      ...applicationBase,
      TapID: applicationId,
      TviID: model.TviID,
      TapApplicationMode: headerDraft.TapApplicationMode,
      TapStartDateTime: startAt.isValid ? startAt.toUTC().toISO() : null,
      TapEndDateTime: endAt.isValid ? endAt.toUTC().toISO() : null,
      TapWaterLiters: parseNum(headerDraft.TapWaterLiters),
      TapFuelExpense: parseNum(headerDraft.TapFuelExpense),
      TapAppliedHectares: parseNum(headerDraft.TapAppliedHectares),
      TapAppliedPlants: parseNum(headerDraft.TapAppliedPlants),
      TapGeneralObservation: headerDraft.TapGeneralObservation.trim() || null,
      SecStatus: true,
      UpdateUserId: userId,
      UpdateDate: now,
    };

    const currentApplications =
      snapshot.Applications as TechnicalVisitSnapshotRow[];
    const nextApplications = isEdit
      ? currentApplications.map((app) =>
          Number(app.TapID) === applicationId ? nextApplication : app,
        )
      : [...currentApplications, nextApplication];

    const currentDetails =
      snapshot.ApplicationDetails as TechnicalVisitSnapshotRow[];
    const activeDetailIds = new Set(
      detailsDraft.filter((d) => (d.TadID ?? 0) !== 0).map((d) => d.TadID),
    );

    const otherDetails = currentDetails.map((detail) => {
      if (Number(detail.TapID) === applicationId) {
        if (!activeDetailIds.has(Number(detail.TadID))) {
          return {
            ...detail,
            SecStatus: false,
            DeleteUserId: userId,
            DeleteDate: now,
          };
        }
      }
      return detail;
    });

    const nextDetails = [...otherDetails];
    for (const draft of detailsDraft) {
      const isDetailEdit = Boolean(draft.TadID && draft.TadID !== 0);
      const detailId = isDetailEdit
        ? draft.TadID
        : createTechnicalVisitTemporaryId();

      const existingIndex = nextDetails.findIndex(
        (d) => Number(d.TadID) === detailId,
      );

      const detailBase =
        existingIndex >= 0
          ? nextDetails[existingIndex]
          : {
              SyncId: randomUUID(),
              SyncVersion: '',
              SecStatus: true,
              CreateUserId: userId,
              UpdateUserId: userId,
              DeleteUserId: null,
              CreateDate: now,
              UpdateDate: now,
              DeleteDate: null,
            };

      const detailRow: TechnicalVisitSnapshotRow = {
        ...detailBase,
        TadID: detailId,
        TapID: applicationId,
        TadFrsID: draft.TadIsObservation ? null : draft.TadFrsID,
        TadFstID: draft.TadIsObservation ? null : draft.TadFstID,
        TadIsObservation: draft.TadIsObservation,
        TadProductDescription: draft.TadProductDescription.trim(),
        TadApplicationType: draft.TadApplicationType ?? 0,
        TadDose: parseNum(draft.TadDose),
        TadDoseUnit: draft.TadDoseUnit,
        TadQuantity: parseNum(draft.TadQuantity),
        TadQuantityUnit: draft.TadQuantityUnit,
        TadObservation: draft.TadObservation.trim() || null,
        SecStatus: true,
        UpdateUserId: userId,
        UpdateDate: now,
      };

      if (existingIndex >= 0) {
        nextDetails[existingIndex] = detailRow;
      } else {
        nextDetails.push(detailRow);
      }
    }

    const nextSnapshot: TechnicalVisitSnapshot = {
      ...snapshot,
      Applications: nextApplications,
      ApplicationDetails: nextDetails,
    };

    setSnapshot(nextSnapshot);
    markDraftDirty();
    toast.success(
      editingApplication
        ? 'Aplicación actualizada en el borrador'
        : 'Aplicación agregada al borrador',
    );
    setApplicationModalVisible(false);
    setEditingApplication(null);
  };

  const upsertSnapshotRow = (
    key: SectionKey,
    idField: string,
    existingRow: TechnicalVisitSnapshotRow | null,
    payload: Record<string, unknown>,
  ) => {
    if (!model || !snapshot) return false;
    const now = DateTime.utc().toISO() ?? '';
    const rows = snapshot[key] as TechnicalVisitSnapshotRow[];
    const existingId = Number(payload[idField] || existingRow?.[idField] || 0);
    const matchedRow =
      existingRow ??
      (existingId !== 0
        ? (rows.find((item) => Number(item[idField]) === existingId) ?? null)
        : null);
    const primaryId =
      existingId !== 0 ? existingId : createTechnicalVisitTemporaryId();

    const base = matchedRow ?? {
      SyncId: randomUUID(),
      SyncVersion: '',
      SecStatus: true,
      CreateUserId: userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: now,
      UpdateDate: now,
      DeleteDate: null,
    };

    const nextRow: TechnicalVisitSnapshotRow = {
      ...base,
      ...payload,
      [idField]: primaryId,
      TviID: model.TviID,
      SecStatus: true,
      UpdateUserId: userId,
      UpdateDate: now,
    };

    const next: TechnicalVisitSnapshot = {
      ...snapshot,
      [key]: matchedRow
        ? rows.map((item) =>
            Number(item[idField]) === primaryId ? nextRow : item,
          )
        : [...rows, nextRow],
    };

    const validationError = validateTechnicalVisitSectionRow(
      key,
      nextRow,
      next,
      String(next.Visit.TviPerformedDate ?? ''),
    );
    if (validationError) {
      toast.error(validationError);
      Alert.alert('Revisa la sección', validationError);
      return false;
    }

    setSnapshot(next);
    markDraftDirty();
    toast.success(
      matchedRow
        ? 'Registro actualizado en el borrador'
        : 'Registro agregado al borrador',
    );
    return true;
  };

  const handleSaveFollowUp = (
    key: 'RecommendationFollowUps' | 'CulturalActivityFollowUps',
    parentField: 'TvrID' | 'TcaID',
    idField: 'TrfID' | 'TcfID',
    statusField: 'TrfStatus' | 'TcfStatus',
    observationField: 'TrfObservation' | 'TcfObservation',
    parentId: number,
    status: number,
    observationText: string,
  ) => {
    if (!model || !snapshot || !status) return;
    const now = DateTime.utc().toISO() ?? '';
    const rows = snapshot[key] as TechnicalVisitSnapshotRow[];
    const existing = rows.find(
      (item) => Number(item[parentField]) === parentId,
    );
    const primaryId = existing
      ? Number(existing[idField])
      : createTechnicalVisitTemporaryId();

    const base = existing ?? {
      SyncId: randomUUID(),
      SyncVersion: '',
      SecStatus: true,
      CreateUserId: userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: now,
      UpdateDate: now,
      DeleteDate: null,
    };

    const nextRow: TechnicalVisitSnapshotRow = {
      ...base,
      [idField]: primaryId,
      [parentField]: parentId,
      TviID: model.TviID,
      [statusField]: status,
      [observationField]: observationText.trim() || null,
      SecStatus: true,
      UpdateUserId: userId,
      UpdateDate: now,
    };

    const nextRows = existing
      ? rows.map((item) =>
          Number(item[parentField]) === parentId ? nextRow : item,
        )
      : [...rows, nextRow];

    setSnapshot({
      ...snapshot,
      [key]: nextRows,
    });
    markDraftDirty();
  };

  const handleSaveEvidenceModal = async (payload: {
    TveID: number;
    TveFilID: number;
    TveDescription: string | null;
    PendingFile?: {
      uri: string;
      name: string;
      mimeType?: string | null;
    } | null;
  }) => {
    if (!model || !snapshot) return;
    let persistedFile = payload.PendingFile ?? null;
    if (persistedFile && persistedFile !== editingEvidence?.PendingFile) {
      persistedFile = await persistAccountFile(
        persistedFile,
        accountIdentityKey,
      );
    }
    const ok = upsertSnapshotRow('Evidences', 'TveID', editingEvidence, {
      TveID: payload.TveID,
      TveFilID: payload.TveFilID,
      TveDescription: payload.TveDescription,
      ...(persistedFile ? { PendingFile: persistedFile } : {}),
    });
    if (ok) {
      setEvidenceModalVisible(false);
      setEditingEvidence(null);
    }
  };

  const saveSectionRow = async () => {
    if (!model || !snapshot || !activeSection) return;
    if (
      activeSection.key === 'ApplicationDetails' &&
      !sectionValues.TadIsObservation
    ) {
      const supplyId = Number(sectionValues.TadFrsID);
      const targetId = Number(sectionValues.TadFstID);
      const targets = catalogOptions.targets.filter(
        (target) =>
          target.FrsID === supplyId &&
          (!plotCropId || target.CltID === plotCropId),
      );
      if (targets.length > 0 && !(targetId > 0)) {
        Alert.alert(
          'Revisa la sección',
          'Selecciona el objetivo del insumo relacionado.',
        );
        return;
      }
    }
    const data: Record<string, unknown> = {};
    for (const field of activeSection.fields) {
      const value = sectionValues[field.key];
      if (field.required && (value === '' || value === undefined)) {
        Alert.alert(
          'Completa los datos',
          'El campo «' + field.label + '» es obligatorio.',
        );
        return;
      }
      if (field.kind === 'boolean') {
        data[field.key] = Boolean(value);
      } else if (field.kind === 'number' || field.kind === 'decimal') {
        if (value === '' || value === undefined) data[field.key] = null;
        else {
          const number = Number(value);
          if (!Number.isFinite(number)) {
            Alert.alert(
              'Dato inválido',
              'Revisa el valor de «' + field.label + '».',
            );
            return;
          }
          data[field.key] = number;
        }
      } else if (field.kind === 'datetime') {
        const parsed = value
          ? DateTime.fromISO(String(value), { setZone: true })
          : null;
        if (field.required && !parsed?.isValid) {
          Alert.alert('Fecha inválida', 'Revisa «' + field.label + '».');
          return;
        }
        data[field.key] = parsed?.isValid ? parsed.toUTC().toISO() : null;
      } else {
        data[field.key] =
          typeof value === 'string' ? value.trim() || null : null;
      }
    }
    const now = DateTime.utc().toISO() ?? '';
    const rows = snapshot[activeSection.key] as TechnicalVisitSnapshotRow[];
    const primaryId = editingRow
      ? editingRow[activeSection.id]
      : createTechnicalVisitTemporaryId();
    const base = editingRow ?? {
      SyncId: randomUUID(),
      SyncVersion: '',
      SecStatus: true,
      CreateUserId: userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: now,
      UpdateDate: now,
      DeleteDate: null,
    };
    const nextRow: TechnicalVisitSnapshotRow = {
      ...base,
      ...data,
      [activeSection.id]: primaryId,
      TviID: model.TviID,
      UpdateUserId: userId,
      UpdateDate: now,
    };
    const next: TechnicalVisitSnapshot = {
      ...snapshot,
      [activeSection.key]: editingRow
        ? rows.map((row) => (row === editingRow ? nextRow : row))
        : [...rows, nextRow],
    };
    const validationError = validateTechnicalVisitSectionRow(
      activeSection.key,
      nextRow,
      next,
      String(next.Visit.TviPerformedDate ?? ''),
    );
    if (validationError) {
      Alert.alert('Revisa la sección', validationError);
      return;
    }
    setSnapshot(next);
    markDraftDirty();
    setActiveSection(null);
    setEditingRow(null);
  };

  const removeSectionRow = (
    definition: SectionDefinition,
    row: Record<string, unknown>,
  ) => {
    if (!model || !snapshot) return;
    const now = DateTime.utc().toISO() ?? '';
    const rows = snapshot[definition.key] as TechnicalVisitSnapshotRow[];
    const remove = (item: TechnicalVisitSnapshotRow) =>
      item === row
        ? { ...item, SecStatus: false, DeleteUserId: userId, DeleteDate: now }
        : item;
    let next: TechnicalVisitSnapshot = {
      ...snapshot,
      [definition.key]: rows.map(remove),
    };
    if (definition.key === 'Applications') {
      next = {
        ...next,
        ApplicationDetails: next.ApplicationDetails.map((item) =>
          Number(item.TapID) === Number(row.TapID)
            ? {
                ...item,
                SecStatus: false,
                DeleteUserId: userId,
                DeleteDate: now,
              }
            : item,
        ),
      };
    }
    if (definition.key === 'Recommendations') {
      next = {
        ...next,
        RecommendationFollowUps: next.RecommendationFollowUps.map((item) =>
          Number(item.TvrID) === Number(row.TvrID)
            ? {
                ...item,
                SecStatus: false,
                DeleteUserId: userId,
                DeleteDate: now,
              }
            : item,
        ),
      };
    }
    if (definition.key === 'CulturalActivities') {
      next = {
        ...next,
        CulturalActivityFollowUps: next.CulturalActivityFollowUps.map((item) =>
          Number(item.TcaID) === Number(row.TcaID)
            ? {
                ...item,
                SecStatus: false,
                DeleteUserId: userId,
                DeleteDate: now,
              }
            : item,
        ),
      };
    }
    setSnapshot(next);
    markDraftDirty();
  };

  const saveCatalogValue = (
    key: 'Phenology' | 'Installations',
    option: { label: string; value: number },
    field: 'TphPercentage' | 'TinIsAvailable',
    value: string | boolean,
  ) => {
    if (!model || !snapshot) return;
    const rows = snapshot[key] as Record<string, unknown>[];
    const stageKey = key === 'Phenology' ? 'TphStage' : 'TinInstallationType';
    const existing = rows.find((row) => row[stageKey] === option.value);
    const now = DateTime.utc().toISO() ?? '';
    const updated = {
      ...existing,
      SyncId: existing?.SyncId ?? randomUUID(),
      SyncVersion: existing?.SyncVersion ?? '',
      SecStatus: true,
      CreateUserId: existing?.CreateUserId ?? userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: existing?.CreateDate ?? now,
      UpdateDate: now,
      DeleteDate: null,
      [key === 'Phenology' ? 'TphID' : 'TinID']:
        existing?.[key === 'Phenology' ? 'TphID' : 'TinID'] ??
        createTechnicalVisitTemporaryId(),
      TviID: model.TviID,
      [stageKey]: option.value,
      [field]: field === 'TphPercentage' ? Number(value) : value,
    };
    const next = {
      ...snapshot,
      [key]: existing
        ? rows.map((row) => (row === existing ? updated : row))
        : [...rows, updated],
    };
    setSnapshot(next);
    markDraftDirty();
  };

  const updatePhenology = (
    option: { label: string; value: number },
    value: string,
  ) => {
    if (!snapshot) return;
    const percentage = Number(value) || 0;
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
      return;
    const rows = snapshot.Phenology as Record<string, unknown>[];
    const otherTotal = rows
      .filter((row) => row.SecStatus !== false && row.TphStage !== option.value)
      .reduce((sum, row) => sum + (Number(row.TphPercentage) || 0), 0);
    if (otherTotal + percentage > 100) {
      Alert.alert(
        'Porcentaje excedido',
        'El total fenológico no puede superar 100 %.',
      );
      return;
    }
    void saveCatalogValue('Phenology', option, 'TphPercentage', value);
  };

  const saveInstallationObservation = (
    option: { label: string; value: number },
    observationText: string,
  ) => {
    if (!model || !snapshot) return;
    const rows = snapshot.Installations as Record<string, unknown>[];
    const existing = rows.find(
      (row) => row.TinInstallationType === option.value,
    );
    const now = DateTime.utc().toISO() ?? '';
    const cleanObservation =
      observationText.trim() === '' ? null : observationText.trim();
    const updated = {
      ...existing,
      SyncId: existing?.SyncId ?? randomUUID(),
      SyncVersion: existing?.SyncVersion ?? '',
      SecStatus: true,
      CreateUserId: existing?.CreateUserId ?? userId,
      UpdateUserId: userId,
      DeleteUserId: null,
      CreateDate: existing?.CreateDate ?? now,
      UpdateDate: now,
      DeleteDate: null,
      TinID: existing?.TinID ?? createTechnicalVisitTemporaryId(),
      TviID: model.TviID,
      TinInstallationType: option.value,
      TinIsAvailable: existing?.TinIsAvailable ?? false,
      TinObservation: cleanObservation,
    };
    const next = {
      ...snapshot,
      Installations: existing
        ? rows.map((row) => (row === existing ? updated : row))
        : [...rows, updated],
    };
    setSnapshot(next);
    markDraftDirty();
  };

  if (!id && !scheduleId)
    return (
      <View className="flex-1 items-center justify-center gap-3 px-6">
        <Text className="text-center text-sm text-muted-foreground">
          Selecciona una visita programada para ver o registrar su detalle.
        </Text>
        <NButton
          variant="outline"
          onPress={() => router.replace('/technical-visits')}
        >
          <ArrowLeft
            size={15}
            className="text-foreground"
          />
          <Text>Volver a visitas</Text>
        </NButton>
      </View>
    );

  if (!model || !snapshot || (id && model.id !== id))
    return (
      <View className="flex-1 items-center justify-center">
        <Text>Cargando visita guardada…</Text>
      </View>
    );

  const signatureUri = snapshot.PendingSignatureFile?.uri ?? signaturePreview;

  const resolvedLot = {
    PlfName: schedule?.PlfName ?? lotMeta.PlfName ?? null,
    VrtDescription: schedule?.VrtDescription ?? lotMeta.VrtDescription ?? null,
    CltDescription: schedule?.CltDescription ?? lotMeta.CltDescription ?? null,
    TypeCropDescription:
      schedule?.TypeCropDescription ?? lotMeta.TypeCropDescription ?? null,
    ProducerName: schedule?.ProducerName ?? lotMeta.ProducerName ?? null,
    FrfName: schedule?.FrfName ?? lotMeta.FrfName ?? null,
    FrfAddress: schedule?.FrfAddress ?? lotMeta.FrfAddress ?? null,
    ZonDescription: schedule?.ZonDescription ?? lotMeta.ZonDescription ?? null,
    SzoDescription: schedule?.SzoDescription ?? lotMeta.SzoDescription ?? null,
    PlfHectares: lotMeta.PlfHectares ?? plotHectares,
  };

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="mx-auto w-full max-w-7xl gap-3.5 px-3 py-3 pb-8 md:gap-5 md:px-4 md:py-5"
      >
      <Modal
        visible={locating || (locationError !== null && !locationDismissed)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!locating) setLocationDismissed(true);
        }}
      >
        <View className="flex-1 items-center justify-center bg-black/50 px-5">
          <View
            accessibilityViewIsModal
            className="w-full max-w-sm items-center gap-3 rounded-xl border border-border bg-card p-6"
          >
            {locating ? (
              <>
                <ActivityIndicator accessibilityLabel="Obteniendo ubicación" />
                <Text role="status">Obteniendo ubicación GPS…</Text>
              </>
            ) : (
              <>
                <MapPin
                  size={24}
                  className="text-warning"
                />
                <Text
                  className="text-center font-poppins-semibold text-sm"
                  role="alert"
                >
                  {locationError}
                </Text>
                <Text className="text-center text-xs text-muted-foreground">
                  Puedes reintentar o continuar para ingresar las coordenadas
                  manualmente o registrar la visita sin GPS.
                </Text>
                <View className="w-full gap-2 pt-1">
                  <NButton
                    className="h-10 w-full"
                    onPress={() => {
                      setLocationDismissed(false);
                      setLocationAttempt((attempt) => attempt + 1);
                    }}
                  >
                    <Text>Reintentar ubicación</Text>
                  </NButton>
                  <NButton
                    className="h-10 w-full"
                    variant="secondary"
                    onPress={() => setLocationDismissed(true)}
                  >
                    <Text>Continuar sin GPS</Text>
                  </NButton>
                  <NButton
                    className="h-9 w-full"
                    variant="ghost"
                    onPress={() => router.replace('/technical-visits')}
                  >
                    <Text>Volver al listado</Text>
                  </NButton>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
      <View className="flex-row items-center gap-3">
        <NButton
          size="icon"
          variant="ghost"
          accessibilityLabel="Volver a programaciones"
          onPress={() => router.replace('/technical-visits')}
        >
          <ArrowLeft
            size={20}
            className="text-foreground"
          />
        </NButton>
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text
              className="font-poppins-semibold text-lg text-foreground"
              numberOfLines={1}
            >
              {resolvedLot.PlfName ?? 'Visita técnica'}
            </Text>
            <View className="rounded-full bg-primary/15 px-2.5 py-0.5">
              <Text className="font-poppins-semibold text-[10px] text-primary">
                {model.TviDocumentNumber
                  ? `${model.TviDocumentSeries ?? 'VT'}-${model.TviDocumentNumber}`
                  : 'Borrador offline'}
              </Text>
            </View>
          </View>
          <Text
            className="text-xs text-muted-foreground"
            numberOfLines={1}
          >
            {[
              resolvedLot.FrfName,
              schedule?.CmpName,
              model.TvsID > 0 ? `Prog. #${model.TvsID}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Registro de campo'}
          </Text>
        </View>
      </View>

      {/* Fecha y resumen compacto de lote */}
      <View className="gap-3 rounded-xl border border-border bg-card p-3.5 md:p-5">
        <View className="flex-row flex-wrap items-end gap-3">
          <NDate
            label="Fecha de visita"
            mode="date"
            value={date}
            onChange={(value) => {
              setDate(value);
              markDraftDirty();
            }}
            required
            containerClassName="min-w-[160px] flex-1"
          />
          <View className="min-w-[160px] flex-1 rounded-lg border border-border/70 bg-muted/40 px-3 py-2">
            <Text className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Ingeniero de campo
            </Text>
            <Text
              className="mt-0.5 font-poppins-semibold text-xs text-foreground"
              numberOfLines={1}
            >
              {schedule?.ResponsibleName ?? '—'}
            </Text>
          </View>
        </View>

        <View className="border-t border-border/60 pt-2">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: lotInfoOpen }}
            onPress={() => setLotInfoOpen((current) => !current)}
            className="flex-row items-center gap-2.5 rounded-lg px-1 py-1.5 active:bg-muted/50"
          >
            <View className="rounded-lg bg-primary/10 p-1.5">
              <Sprout
                size={15}
                className="text-primary"
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-poppins-semibold text-xs text-foreground">
                Información del lote
              </Text>
              <Text
                className="text-[11px] text-muted-foreground"
                numberOfLines={1}
              >
                {[
                  resolvedLot.CltDescription,
                  resolvedLot.VrtDescription,
                  resolvedLot.PlfHectares != null
                    ? `${resolvedLot.PlfHectares} ha`
                    : null,
                  resolvedLot.ZonDescription,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Ver detalles del lote y productor'}
              </Text>
            </View>
            {lotInfoOpen ? (
              <ChevronUp
                size={16}
                className="text-muted-foreground"
              />
            ) : (
              <ChevronDown
                size={16}
                className="text-muted-foreground"
              />
            )}
          </Pressable>
          {lotInfoOpen ? (
            <View className="mt-2.5 gap-3 border-t border-border/50 pt-3 md:flex-row md:gap-5">
              <View className="min-w-0 flex-1 gap-2">
                <LotHeading
                  title="Lote y cultivo"
                  icon={Sprout}
                />
                <LotValue
                  label="Cultivo"
                  value={resolvedLot.CltDescription}
                />
                <LotValue
                  label="Variedad"
                  value={resolvedLot.VrtDescription}
                />
                <LotValue
                  label="Tipo cultivo"
                  value={resolvedLot.TypeCropDescription}
                />
                {resolvedLot.PlfHectares != null ? (
                  <LotValue
                    label="Área"
                    value={`${resolvedLot.PlfHectares} ha`}
                  />
                ) : null}
              </View>
              <View className="min-w-0 flex-1 gap-2">
                <LotHeading
                  title="Productor y ubicación"
                  icon={Building2}
                />
                <LotValue
                  label="Productor"
                  value={resolvedLot.ProducerName}
                />
                <LotValue
                  label="Fundo"
                  value={resolvedLot.FrfName}
                />
                {resolvedLot.FrfAddress ? (
                  <LotValue
                    label="Dirección"
                    value={resolvedLot.FrfAddress}
                  />
                ) : null}
                {resolvedLot.ZonDescription || resolvedLot.SzoDescription ? (
                  <LotValue
                    label="Zona"
                    value={[
                      resolvedLot.ZonDescription,
                      resolvedLot.SzoDescription,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </View>
      <TechnicalVisitSections
        snapshot={snapshot}
        options={definitionOptions}
        objectives={catalogOptions.objectives}
        onAdd={(key, parent) => openSection(key, undefined, parent)}
        onEdit={(key, row) => openSection(key, row)}
        onRemove={(key, row) => {
          const definition = editableSections.find((item) => item.key === key);
          if (definition) void removeSectionRow(definition, row);
        }}
        onSaveDiagnosis={(payload) => {
          void upsertSnapshotRow('Diagnoses', 'TvdID', null, {
            ...payload,
            FrsID: null,
          });
        }}
        onRecommendationFollowUpChange={(recommendationId, status, obs) =>
          handleSaveFollowUp(
            'RecommendationFollowUps',
            'TvrID',
            'TrfID',
            'TrfStatus',
            'TrfObservation',
            recommendationId,
            status,
            obs,
          )
        }
        onCulturalFollowUpChange={(activityId, status, obs) =>
          handleSaveFollowUp(
            'CulturalActivityFollowUps',
            'TcaID',
            'TcfID',
            'TcfStatus',
            'TcfObservation',
            activityId,
            status,
            obs,
          )
        }
        onPhenology={updatePhenology}
        onInstallation={(option, value) =>
          void saveCatalogValue(
            'Installations',
            option,
            'TinIsAvailable',
            value,
          )
        }
        onInstallationObservation={(option, currentObservation) =>
          setInstallationCommentTarget({
            option,
            observation: currentObservation,
          })
        }
        onEvidence={() => {
          setEditingEvidence(null);
          setEvidenceModalVisible(true);
        }}
      />
      <View className="gap-3 rounded-xl border border-border bg-card p-3.5 md:gap-4 md:p-5">
        <VisitSectionHeading
          title="Cierre de visita"
          subtitle="Ubicación GPS, observaciones generales y firma opcional del productor."
          icon={ClipboardCheck}
        />
        {!latitude || !longitude ? (
          <View className="flex-row items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2">
            <View className="min-w-0 flex-1 flex-row items-center gap-2">
              <MapPin
                size={15}
                className="text-warning"
              />
              <Text className="flex-1 text-xs text-foreground">
                Sin coordenadas GPS capturadas. Puedes reintentar o ingresarlas
                manualmente.
              </Text>
            </View>
            <NButton
              size="sm"
              variant="outline"
              onPress={() => {
                setLocationDismissed(false);
                setLocationAttempt((attempt) => attempt + 1);
              }}
            >
              <Text className="text-xs">Reintentar</Text>
            </NButton>
          </View>
        ) : null}
        <View className="flex-row flex-wrap items-end gap-3 md:gap-4">
          <NText
            label="Latitud GPS"
            value={latitude}
            onChange={(value) => {
              const sanitized = value
                .replace(/[^0-9.-]/g, '')
                .replace(/(?!^)-/g, '');
              setLatitude(sanitized);
              markDraftDirty();
            }}
            editable={locationError !== null || !latitude}
            clearable={locationError !== null}
            placeholder="Ej. -5.1945"
            containerClassName="min-w-[140px] flex-1"
          />
          <NText
            label="Longitud GPS"
            value={longitude}
            onChange={(value) => {
              const sanitized = value
                .replace(/[^0-9.-]/g, '')
                .replace(/(?!^)-/g, '');
              setLongitude(sanitized);
              markDraftDirty();
            }}
            editable={locationError !== null || !longitude}
            clearable={locationError !== null}
            placeholder="Ej. -80.6328"
            containerClassName="min-w-[140px] flex-1"
          />
        </View>
        <View className="gap-4 md:flex-row md:items-start">
          <NTextarea
            label="Observaciones generales"
            value={observation}
            onChange={(value) => {
              setObservation(value);
              markDraftDirty();
            }}
            placeholder="Describe los hallazgos del recorrido"
            rows={5}
            containerClassName="min-w-0 md:flex-1"
          />
          <View className="min-w-0 gap-3 md:flex-1">
            <Text className="text-xs text-muted-foreground">
              Firma del productor (opcional)
            </Text>
            <View
              className={`h-40 items-center justify-center overflow-hidden rounded-xl border border-border ${signatureUri ? 'bg-white' : 'bg-muted/40'}`}
            >
              {signatureUri ? (
                <Image
                  source={{ uri: signatureUri }}
                  contentFit="contain"
                  style={{ width: '100%', height: '100%' }}
                  accessibilityLabel="Firma del productor"
                />
              ) : (
                <Text className="text-sm text-muted-foreground">
                  {signatureFileId > 0
                    ? 'Firma registrada · vista previa no disponible'
                    : 'Firma del productor'}
                </Text>
              )}
            </View>
            <NSignature
              onSave={saveSignature}
              disabled={saving}
              hasSignature={Boolean(signatureUri || signatureFileId > 0)}
            />
          </View>
        </View>
      </View>
      <Modal
        visible={activeSection !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveSection(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/60 px-4 py-6">
          <ScrollView
            className="max-h-[90%] w-full max-w-3xl rounded-xl border border-border bg-background"
            contentContainerClassName="gap-4 p-5"
          >
            <View className="flex-row items-center justify-between gap-3 border-b border-border pb-3">
              <Text className="flex-1 text-xl font-poppins-semibold">
                {editingRow ? 'Editar ' : 'Agregar '}
                {activeSection?.label}
              </Text>
              <NButton
                variant="ghost"
                size="icon"
                accessibilityLabel="Cerrar formulario"
                onPress={() => setActiveSection(null)}
              >
                <X
                  size={18}
                  className="text-muted-foreground"
                />
              </NButton>
            </View>
            {activeSection?.fields.map((field) => {
              const selectedSupplyId = Number(
                sectionValues.TadFrsID || sectionValues.FrsID || 0,
              );
              const fieldOptions =
                field.key === 'TadFrsID' || field.key === 'FrsID'
                  ? catalogOptions.supplies
                  : field.key === 'TadFstID' || field.key === 'FstID'
                    ? catalogOptions.targets
                        .filter(
                          (item) =>
                            (!plotCropId || item.CltID === plotCropId) &&
                            (!selectedSupplyId ||
                              item.FrsID === selectedSupplyId),
                        )
                        .map(({ label, value }) => ({ label, value }))
                    : field.key === 'ObjID'
                      ? catalogOptions.objectives
                      : field.key === 'OwsID'
                        ? catalogOptions.waterSources
                        : null;
              const items = field.definitionCode
                ? (definitionOptions[field.definitionCode] ?? [])
                : fieldOptions
                  ? fieldOptions
                  : field.key === 'TapID'
                    ? applicationOptions
                    : field.key === 'TvrID'
                      ? previousRecommendationOptions
                      : field.key === 'TcaID'
                        ? previousCulturalActivityOptions
                        : null;
              if (items) {
                return (
                  <NSelect
                    key={field.key}
                    label={field.label}
                    items={items}
                    itemText="label"
                    itemValue="value"
                    value={
                      sectionValues[field.key] === ''
                        ? null
                        : Number(sectionValues[field.key])
                    }
                    onChange={(value) =>
                      setSectionValues((current) => {
                        const next = {
                          ...current,
                          [field.key]: value == null ? '' : String(value),
                        };
                        if (field.key === 'TadFrsID' && value != null) {
                          const supply = catalogOptions.supplies.find(
                            (item) => item.value === Number(value),
                          );
                          if (supply) next.TadProductDescription = supply.label;
                          next.TadFstID = '';
                        }
                        if (field.key === 'FrsID' && value != null) {
                          const supply = catalogOptions.supplies.find(
                            (item) => item.value === Number(value),
                          );
                          if (supply) next.TvrProductDescription = supply.label;
                          next.FstID = '';
                        }
                        return next;
                      })
                    }
                    placeholder="Selecciona una opción descargada"
                    searchable
                    clearable
                    disabled={
                      (field.key === 'TadFstID' || field.key === 'FstID') &&
                      items.length === 0
                    }
                    required={field.required}
                  />
                );
              }
              return field.kind === 'boolean' ? (
                <NSwitch
                  key={field.key}
                  label={field.label}
                  value={Boolean(sectionValues[field.key])}
                  onValueChange={(value) =>
                    setSectionValues((current) => ({
                      ...current,
                      [field.key]: value,
                    }))
                  }
                />
              ) : field.kind === 'datetime' ? (
                <NDate
                  key={field.key}
                  label={field.label}
                  mode="datetime"
                  value={String(sectionValues[field.key] || '')}
                  onChange={(value) =>
                    setSectionValues((current) => ({
                      ...current,
                      [field.key]: value,
                    }))
                  }
                />
              ) : (
                <NText
                  key={field.key}
                  accessibilityLabel={field.label}
                  label={field.label}
                  value={String(sectionValues[field.key] ?? '')}
                  onChange={(value) =>
                    setSectionValues((current) => ({
                      ...current,
                      [field.key]: value,
                    }))
                  }
                  number={field.kind === 'number'}
                  decimal={field.kind === 'decimal'}
                  required={field.required}
                />
              );
            })}
            <View className="flex-row justify-end gap-3 border-t border-border pt-3">
              <NButton
                variant="outline"
                onPress={() => setActiveSection(null)}
              >
                <Text>Cancelar</Text>
              </NButton>
              <NButton onPress={() => void saveSectionRow()}>
                <Save
                  size={16}
                  className="text-primary-foreground"
                />
                <Text>
                  {editingRow ? 'Aplicar cambios' : 'Agregar al borrador'}
                </Text>
              </NButton>
            </View>
          </ScrollView>
        </View>
      </Modal>
      <Modal
        visible={installationCommentTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInstallationCommentTarget(null)}
      >
        <View className="flex-1 items-center justify-center bg-black/60 px-4 py-6">
          <View className="w-full max-w-lg rounded-xl border border-border bg-background p-5 gap-4">
            <View className="flex-row items-center justify-between border-b border-border pb-3">
              <View className="flex-1">
                <Text className="text-lg font-poppins-semibold">
                  Comentario de instalación
                </Text>
                <Text className="text-xs font-poppins-medium text-primary">
                  {installationCommentTarget?.option.label}
                </Text>
              </View>
              <NButton
                variant="ghost"
                size="icon"
                accessibilityLabel="Cerrar"
                onPress={() => setInstallationCommentTarget(null)}
              >
                <X
                  size={18}
                  className="text-muted-foreground"
                />
              </NButton>
            </View>

            <NTextarea
              label="Comentario / Observación"
              value={installationCommentTarget?.observation ?? ''}
              onChange={(value) =>
                setInstallationCommentTarget((prev) =>
                  prev ? { ...prev, observation: value } : null,
                )
              }
              placeholder="Escribe una observación sobre la disponibilidad o estado de esta instalación..."
              rows={4}
            />

            <View className="flex-row justify-end gap-3 pt-2">
              <NButton
                variant="outline"
                onPress={() => setInstallationCommentTarget(null)}
              >
                <Text>Cancelar</Text>
              </NButton>
              <NButton
                onPress={() => {
                  if (installationCommentTarget) {
                    saveInstallationObservation(
                      installationCommentTarget.option,
                      installationCommentTarget.observation,
                    );
                    setInstallationCommentTarget(null);
                  }
                }}
              >
                <Text className="text-primary-foreground font-poppins-medium">
                  Guardar comentario
                </Text>
              </NButton>
            </View>
          </View>
        </View>
      </Modal>
      <TechnicalVisitApplicationModal
        visible={applicationModalVisible}
        onClose={() => {
          setApplicationModalVisible(false);
          setEditingApplication(null);
        }}
        application={editingApplication}
        existingDetails={
          editingApplication
            ? (snapshot?.ApplicationDetails ?? []).filter(
                (item) =>
                  Number(item.TapID) === Number(editingApplication.TapID),
              )
            : []
        }
        plotHectares={plotHectares}
        plotCropId={plotCropId}
        options={{
          OAG_FIELD_APPLICATION_MODE:
            definitionOptions.OAG_FIELD_APPLICATION_MODE,
          OAG_APPLICATION_TYPE: definitionOptions.OAG_APPLICATION_TYPE,
          OAG_DOSE_UNIT: definitionOptions.OAG_DOSE_UNIT,
          OAG_APPLICATION_QUANTITY_UNIT:
            definitionOptions.OAG_APPLICATION_QUANTITY_UNIT,
        }}
        supplies={catalogOptions.supplies}
        targets={catalogOptions.targets}
        onSave={handleSaveApplicationModal}
      />
      <TechnicalVisitActivityModal
        visible={activityModalVisible}
        onClose={() => {
          setActivityModalVisible(false);
          setEditingActivity(null);
        }}
        row={editingActivity}
        options={definitionOptions}
        waterSources={catalogOptions.waterSources}
        onSave={(payload) => {
          const ok = upsertSnapshotRow(
            'Activities',
            'TvaID',
            editingActivity,
            payload,
          );
          if (ok) {
            setActivityModalVisible(false);
            setEditingActivity(null);
          }
        }}
      />
      <TechnicalVisitRecommendationModal
        visible={recommendationModalVisible}
        onClose={() => {
          setRecommendationModalVisible(false);
          setEditingRecommendation(null);
        }}
        row={editingRecommendation}
        plotCropId={plotCropId}
        options={definitionOptions}
        supplies={catalogOptions.supplies}
        targets={catalogOptions.targets}
        onSave={(payload) => {
          const ok = upsertSnapshotRow(
            'Recommendations',
            'TvrID',
            editingRecommendation,
            payload,
          );
          if (ok) {
            setRecommendationModalVisible(false);
            setEditingRecommendation(null);
          }
        }}
      />
      <TechnicalVisitCulturalActivityModal
        visible={culturalModalVisible}
        onClose={() => {
          setCulturalModalVisible(false);
          setEditingCultural(null);
        }}
        row={editingCultural}
        options={definitionOptions}
        onSave={(payload) => {
          const ok = upsertSnapshotRow(
            'CulturalActivities',
            'TcaID',
            editingCultural,
            payload,
          );
          if (ok) {
            setCulturalModalVisible(false);
            setEditingCultural(null);
          }
        }}
      />
      <TechnicalVisitEvidenceModal
        visible={evidenceModalVisible}
        onClose={() => {
          setEvidenceModalVisible(false);
          setEditingEvidence(null);
        }}
        row={editingEvidence}
        onPickFile={chooseImage}
        onSave={(payload) => {
          void handleSaveEvidenceModal(payload);
        }}
      />
      </ScrollView>
      <View className="border-t border-border bg-card px-4 py-2.5 md:px-6">
        <View className="mx-auto w-full max-w-7xl flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text
              role={saveFeedback?.error ? 'alert' : undefined}
              className={`text-xs ${
                saveFeedback?.error
                  ? 'font-poppins-semibold text-destructive'
                  : draftDirty
                    ? 'font-poppins-semibold text-warning'
                    : 'text-muted-foreground'
              }`}
              numberOfLines={2}
            >
              {saveFeedback?.message ??
                (draftDirty
                  ? 'Tienes cambios sin guardar'
                  : 'Guardado localmente')}
            </Text>
          </View>
          <NButton
            className="h-9 px-4"
            disabled={saving}
            onPress={() => void save()}
          >
            <Save
              size={15}
              className="text-primary-foreground"
            />
            <Text className="text-xs font-poppins-semibold text-primary-foreground">
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </Text>
          </NButton>
        </View>
      </View>
    </View>
  );
}

function LotHeading({
  title,
  icon: Icon,
}: {
  title: string;
  icon: typeof Sprout;
}) {
  return (
    <View className="mb-1 flex-row items-center gap-2">
      <View className="rounded-lg bg-primary/10 p-2">
        <Icon
          size={17}
          className="text-primary"
        />
      </View>
      <Text className="text-[11px] font-poppins-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </Text>
    </View>
  );
}

function LotValue({ label, value }: { label: string; value: unknown }) {
  return (
    <View className="flex-row items-start justify-between gap-3">
      <Text className="text-sm text-muted-foreground">{label}</Text>
      <Text className="min-w-0 flex-1 text-right text-sm">
        {value == null || value === '' ? '—' : String(value)}
      </Text>
    </View>
  );
}
