import { DateTime } from 'luxon';
import {
  LicensePayloadSchema,
  OfflineLeaseSchema,
  type OfflineLease,
  type LicenseMyStatusSchema,
} from '@/contracts/license';
import type { z } from 'zod';

export function validateLeaseBinding(
  licenseInput: unknown,
  leaseInput: unknown,
  userId: number,
  fingerprint: string,
): OfflineLease {
  const license = LicensePayloadSchema.parse(licenseInput);
  const lease = OfflineLeaseSchema.parse(leaseInput);
  const start = DateTime.fromISO(lease.IssuedAtUtc).toMillis();
  const end = DateTime.fromISO(lease.ExpiresAtUtc).toMillis();
  if (
    license.AppSeats < 1 ||
    !license.Modules.includes('OperationsAgr') ||
    !license.AllowedOptions.includes('OAG_TECHNICAL_VISIT') ||
    lease.UsrID !== userId ||
    lease.DevicePublicKeySha256 !== fingerprint ||
    lease.InstallationId !== license.InstallationId ||
    lease.LicenseId !== license.LicenseId ||
    start < DateTime.fromISO(license.NotBeforeUtc).toMillis() ||
    end > DateTime.fromISO(license.ExpiresAtUtc).toMillis() ||
    end <= start ||
    end - start > license.OfflineLeaseDays * 86_400_000
  )
    throw new Error(
      'El permiso offline no corresponde a esta cuenta o dispositivo.',
    );
  return lease;
}

export function licenseTimeAllowed(
  lease: OfflineLease,
  nowMs: number,
  lastServerUtc: string,
  lastObservedUtc: string,
): boolean {
  const trusted = Math.max(
    DateTime.fromISO(lastServerUtc).toMillis(),
    DateTime.fromISO(lastObservedUtc).toMillis(),
  );
  return (
    Number.isFinite(trusted) &&
    nowMs + 300_000 >= trusted &&
    nowMs + 300_000 >= DateTime.fromISO(lease.IssuedAtUtc).toMillis() &&
    nowMs < DateTime.fromISO(lease.ExpiresAtUtc).toMillis()
  );
}

/** La indisponibilidad central explícita no revoca un permiso offline ya firmado. */
export function centralAllowsOffline(
  status: Pick<
    z.infer<typeof LicenseMyStatusSchema>,
    'Enabled' | 'Allowed' | 'Channel' | 'OfflineMayContinue'
  >,
): boolean {
  return (
    status.Enabled &&
    !status.Allowed &&
    status.Channel === 3 &&
    status.OfflineMayContinue
  );
}
