import { z } from 'zod';

export const OagTravelMobileLotSchema = z.object({
  TviID: z.number().int(),
  ItsID: z.number().int(),
  FrfName: z.string(),
  PlfName: z.string(),
  PlfCodeSenasa: z.string(),
  CltDescription: z.string(),
  VrtDescription: z.string(),
  TviQuantity: z.number().int(),
  ItsQuantity: z.number().int(),
  TypeCharge: z.number().int().optional().default(0),
  TypeChargeDescription: z.string().optional().default(''),
  TviShippingGuide: z.string(),
  TviIsProvisional: z.boolean(),
  TviShippingGuideFilID: z.number().int().nullable().optional(),
  TviShippingGuideXmlFilID: z.number().int().nullable().optional(),
  TviShippingGuideCdrFilID: z.number().int().nullable().optional(),
  TviQrFilID: z.number().int().nullable().optional(),
  TviDocWorkflowStatus: z.number().int(),
  PrsIDSupervice: z.number().int(),
  PrsIDHarvestLeader: z.number().int().nullable().optional(),
});

export const OagTravelMobileFieldSchema = z.object({
  TvlID: z.number().int(),
  TvlDate: z.string(),
  Enrollment: z.string(),
  DriverName: z.string(),
  TvlStatus: z.number().int(),
  TvlStatusDescription: z.string(),
  TvlIsTransshipment: z.boolean(),
  TvlPreviousID: z.number().int().nullable().optional(),
  Lots: z.array(OagTravelMobileLotSchema),
});

export type OagTravelMobileLot = z.infer<typeof OagTravelMobileLotSchema>;
export type OagTravelMobileField = z.infer<typeof OagTravelMobileFieldSchema>;
