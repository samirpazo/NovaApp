import { z } from 'zod';
import { createResponseApiSchema } from '@/contracts/api';

const utc = z.string().datetime({ offset: true });
export const LicenseHeaderSchema = z
  .object({
    alg: z.literal('ES256'),
    typ: z.string().min(1),
    kid: z.string().min(1).max(128),
  })
  .strict();
export const LicensePayloadSchema = z
  .object({
    Version: z.literal(2),
    LicenseId: z.string().uuid(),
    Product: z.literal('Nova'),
    InstallationId: z.string().uuid(),
    InstallationPublicKeyPem: z.string().min(1).max(8192),
    Revision: z.number().int().positive(),
    Customer: z.string().min(1).max(256),
    NotBeforeUtc: utc,
    ExpiresAtUtc: utc,
    WebSeats: z.number().int().min(0).max(100000),
    AppSeats: z.number().int().min(0).max(100000),
    MaxWebSessionsPerUser: z.number().int().min(1).max(100),
    MaxAppDevicesPerUser: z.number().int().min(1).max(100),
    OfflineLeaseDays: z.number().int().min(1).max(365),
    Modules: z.array(z.string().min(1).max(128)).max(200),
    AllowedOptions: z
      .array(
        z
          .string()
          .min(1)
          .max(128)
          .refine((value) => !value.includes('*'), 'No se admiten comodines.'),
      )
      .max(2000)
      .refine(
        (values) => new Set(values).size === values.length,
        'No se admiten opciones duplicadas.',
      ),
  })
  .strict();
export const OfflineLeaseSchema = z
  .object({
    Version: z.literal(1),
    InstallationId: z.string().uuid(),
    LicenseId: z.string().uuid(),
    UsrID: z.number().int().positive(),
    AssignmentId: z.number().int().positive(),
    Generation: z.string().uuid(),
    DevicePublicKeySha256: z.string().regex(/^[A-F0-9]{64}$/),
    IssuedAtUtc: utc,
    ExpiresAtUtc: utc,
  })
  .strict();
export const LicenseMyStatusSchema = z.object({
  Enabled: z.boolean(),
  Allowed: z.boolean(),
  OfflineMayContinue: z.boolean(),
  Reason: z.string().min(1),
  Channel: z.union([z.literal(1), z.literal(3)]),
  OfflineUntilUtc: utc.nullable(),
});
export const LicenseStatusResponseSchema = createResponseApiSchema(
  LicenseMyStatusSchema,
);
export const LicenseChallengeResponseSchema = createResponseApiSchema(
  z.object({
    DeviceId: z.number().int().positive(),
    Challenge: z.string().min(1).max(1024),
  }),
);
export const LicenseLeaseResponseSchema = createResponseApiSchema(
  z.object({
    Document: z.string().min(1).max(65536),
    LicenseDocument: z.string().min(1).max(65536),
    ServerUtc: utc,
  }),
);
export const StoredLicenseSchema = z.object({
  Document: z.string().min(1).max(65536),
  LicenseDocument: z.string().min(1).max(65536),
  LastServerUtc: utc,
  LastObservedUtc: utc,
});
export type OfflineLease = z.infer<typeof OfflineLeaseSchema>;
export type StoredLicense = z.infer<typeof StoredLicenseSchema>;
