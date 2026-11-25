import type { StoredLicense } from '@/contracts/license';
export function readLicenseRecord(scope: string): Promise<StoredLicense | null>;
export function saveLicenseRecord(
  scope: string,
  record: StoredLicense,
): Promise<void>;
