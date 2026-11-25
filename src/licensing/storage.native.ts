import { File, Paths } from 'expo-file-system';
import { storage } from '@/lib/storage';
import { StoredLicenseSchema, type StoredLicense } from '@/contracts/license';

function file(scope: string): File {
  if (!/^[a-fA-F0-9]{64}$/.test(scope))
    throw new Error('Cuenta de licencia inválida.');
  return new File(Paths.document, `nova-license-${scope}.json`);
}

export async function readLicenseRecord(
  scope: string,
): Promise<StoredLicense | null> {
  const target = file(scope);
  const anchor = await storage.getItem(`nova.license.time.${scope}`);
  if (!target.exists || !anchor) return null;
  return StoredLicenseSchema.parse({
    ...JSON.parse(await target.text()),
    ...JSON.parse(anchor),
  });
}

const writes = new Map<string, Promise<void>>();
export async function saveLicenseRecord(
  scope: string,
  record: StoredLicense,
): Promise<void> {
  const operation = (writes.get(scope) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const target = file(scope);
      if (!target.exists) target.create();
      // Los documentos son públicos y firmados; las claves y el ancla temporal no salen del almacén seguro.
      target.write(
        JSON.stringify({
          Document: record.Document,
          LicenseDocument: record.LicenseDocument,
        }),
      );
      await storage.setItem(
        `nova.license.time.${scope}`,
        JSON.stringify({
          LastServerUtc: record.LastServerUtc,
          LastObservedUtc: record.LastObservedUtc,
        }),
      );
    });
  writes.set(scope, operation);
  try {
    await operation;
  } finally {
    if (writes.get(scope) === operation) writes.delete(scope);
  }
}
