import { z } from 'zod';

export const SIGN_DOC_STATUS = {
  Pending: 1,
  InProgress: 2,
  Signed: 3,
  Rejected: 4,
  Cancelled: 5,
  Expired: 6,
} as const;

export const SignaturePlacementSchema = z.object({
  Page: z.number().int().nonnegative(),
  X: z.number(),
  Y: z.number(),
  Width: z.number().positive(),
  Height: z.number().positive(),
  Angle: z.number().int(),
});

export const SignDocumentSignerStateSchema = z.object({
  Order: z.number().int().positive(),
  TurnGuid: z.string(),
  PrsID: z.number().int().positive(),
  Dni: z.string(),
  PrsFullName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  Placement: SignaturePlacementSchema,
  Status: z.number().int(),
  StatusName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  SignedFilID: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
  SignedSha256: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  SignedAt: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  RevocationCheckedAt: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  RejectReason: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
});

export const SignDocumentItemSchema = z.object({
  SgdID: z.number().int(),
  SgdGuid: z.string(),
  SgdTitle: z.string(),
  SgdDescription: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  SgdStatus: z.number().int(),
  SgdStatusName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  SgdOriginalName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  SgdCreatedByName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  SgdExpiresAt: z.string(),
  SgdCompletedAt: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  SgdRejectReason: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  SgdSignedFilID: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
  IsMyTurn: z
    .boolean()
    .nullish()
    .transform((v) => v ?? false),
  MySignerOrder: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
  MySignerStatus: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
  Signers: z
    .array(SignDocumentSignerStateSchema)
    .nullish()
    .transform((v) => v ?? []),
});
export type SignDocumentItem = z.infer<typeof SignDocumentItemSchema>;

export const PagedSignDocumentSchema = z.object({
  Data: z.array(SignDocumentItemSchema),
  TotalCount: z.number().int().nonnegative(),
  Page: z.number().int().nonnegative().optional(),
  PageSize: z.number().int().positive().optional(),
});

export const SignDocumentManifestSchema = z.object({
  DocumentGuid: z.string(),
  TurnGuid: z.string(),
  Title: z.string(),
  Description: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  Dni: z.string(),
  OriginalName: z.string(),
  Length: z.number().int().nonnegative(),
  Sha256: z.string(),
  ExpiresAt: z.string(),
  Placement: SignaturePlacementSchema,
  SignerOrder: z.number().int().positive(),
  SignerCount: z.number().int().positive(),
  MaxInputBytes: z.number().int().positive(),
  MaxOutputBytes: z.number().int().positive(),
});
export type SignDocumentManifest = z.infer<typeof SignDocumentManifestSchema>;

export const SignDocumentReceiptSchema = z.object({
  DocumentGuid: z.string(),
  TurnGuid: z.string(),
  DocumentStatus: z.number().int(),
  DocumentStatusName: z.string(),
  SignerOrder: z.number().int().positive(),
  SignerCount: z.number().int().positive(),
  Sha256: z.string(),
  SignedAt: z.string(),
  SignatureVerified: z.boolean(),
  RevocationChecked: z.boolean(),
  RevocationCheckedAt: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
});
export type SignDocumentReceipt = z.infer<typeof SignDocumentReceiptSchema>;
