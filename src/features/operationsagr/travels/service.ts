import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

import { createResponseApiSchema } from '@/contracts/api';
import {
  OagTravelMobileFieldSchema,
  type OagTravelMobileField,
} from '@/contracts/operationsagr/OagMobileTravel';
import { getForUser, postForUser } from '@/lib/api';
import { uploadManagedFile, type PickedFile } from '@/lib/fileService';

const GUIDE_GEN_PARAMETER = 'ROUTE_OAG_TRAVEL_GUIDE';

export async function getMobileFieldTravels(
  userId: number,
  params?: {
    startDate?: string;
    endDate?: string;
    onlyMine?: boolean;
  },
): Promise<OagTravelMobileField[]> {
  const response = await getForUser('/OagTravel/MobileFieldList', userId, {
    params: {
      startDate: params?.startDate,
      endDate: params?.endDate,
      onlyMine: params?.onlyMine ?? true,
    },
  });

  const envelope = createResponseApiSchema(
    z.array(OagTravelMobileFieldSchema),
  ).parse(response.data);

  if (!envelope.Succeeded) {
    throw new Error(
      envelope.Message || 'No se pudieron obtener los traslados.',
    );
  }
  return envelope.Data ?? [];
}

export async function registerMobileTravelGuide(params: {
  userId: number;
  tvlId: number;
  tviId: number;
  series: string;
  correlative: string;
  grossWeightKg: number;
  observation?: string;
  isProvisional: boolean;
  file?: PickedFile | null;
  existingFileId?: number | null;
  xmlFile?: PickedFile | null;
  existingXmlFileId?: number | null;
  cdrFile?: PickedFile | null;
  existingCdrFileId?: number | null;
}): Promise<void> {
  const cleanSeries = params.series.trim().toUpperCase();
  const cleanCorrelative = params.correlative.replace(/\D/g, '');
  if (!cleanSeries || !cleanCorrelative) {
    throw new Error('Ingrese la serie y el número correlativo de la guía.');
  }
  if (!Number.isFinite(params.grossWeightKg) || params.grossWeightKg <= 0) {
    throw new Error('Ingrese un peso bruto (KG) mayor a 0.');
  }
  const guideNumber = `${cleanSeries}-${cleanCorrelative.padStart(8, '0')}`;

  let fileId = params.existingFileId ?? null;
  if (params.file) {
    const uploaded = await uploadManagedFile(
      params.file,
      GUIDE_GEN_PARAMETER,
      randomUUID(),
      params.userId,
    );
    fileId = uploaded.FileId;
  }

  if (!fileId) {
    throw new Error('Adjunte el documento (PDF o imagen) de la guía.');
  }

  let xmlFileId = params.existingXmlFileId ?? null;
  if (params.xmlFile) {
    const uploadedXml = await uploadManagedFile(
      params.xmlFile,
      GUIDE_GEN_PARAMETER,
      randomUUID(),
      params.userId,
    );
    xmlFileId = uploadedXml.FileId;
  }

  let cdrFileId = params.existingCdrFileId ?? null;
  if (params.cdrFile) {
    const uploadedCdr = await uploadManagedFile(
      params.cdrFile,
      GUIDE_GEN_PARAMETER,
      randomUUID(),
      params.userId,
    );
    cdrFileId = uploadedCdr.FileId;
  }

  const response = await postForUser(
    `/OagTravel/${params.tvlId}/RegisterGuide`,
    {
      TviIDs: [params.tviId],
      GuideNumber: guideNumber,
      IsManual: true,
      IsProvisional: params.isProvisional,
      ShippingGuideFilID: fileId,
      ShippingGuideXmlFilID: xmlFileId,
      ShippingGuideCdrFilID: cdrFileId,
      GrossWeightKg: params.grossWeightKg,
      Observation: params.observation?.trim() || null,
    },
    params.userId,
  );

  const envelope = createResponseApiSchema(z.unknown()).parse(response.data);
  if (!envelope.Succeeded) {
    throw new Error(envelope.Message || 'No se pudo registrar la guía.');
  }
}

export async function uploadMobileTravelQr(params: {
  userId: number;
  tvlId: number;
  tviId: number;
  file: PickedFile;
}): Promise<number> {
  const uploaded = await uploadManagedFile(
    params.file,
    GUIDE_GEN_PARAMETER,
    randomUUID(),
    params.userId,
  );

  const response = await postForUser(
    `/OagTravel/${params.tvlId}/UploadQr`,
    {
      TviIDs: [params.tviId],
      TviQrFilID: uploaded.FileId,
    },
    params.userId,
  );

  const envelope = createResponseApiSchema(z.boolean().nullable()).parse(
    response.data,
  );
  if (!envelope.Succeeded) {
    throw new Error(envelope.Message || 'No se pudo vincular el QR SENASA.');
  }
  return uploaded.FileId;
}
