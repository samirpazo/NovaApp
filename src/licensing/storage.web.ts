import { storage } from '@/lib/storage';
import { StoredLicenseSchema, type StoredLicense } from '@/contracts/license';

export async function readLicenseRecord(
  scope: string,
): Promise<StoredLicense | null> {
  const value = await storage.getItem(`nova.license.${scope}`);
  return value ? StoredLicenseSchema.parse(JSON.parse(value)) : null;
}

export async function saveLicenseRecord(
  scope: string,
  record: StoredLicense,
): Promise<void> {
  await storage.setItem(`nova.license.${scope}`, JSON.stringify(record));
}
