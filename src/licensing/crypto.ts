import { requireOptionalNativeModule } from 'expo';

import type { LicenseCrypto } from './crypto.types';
export type { LicenseCrypto } from './crypto.types';

export function licenseCrypto(): LicenseCrypto {
  const crypto =
    requireOptionalNativeModule<LicenseCrypto>('NovaLicenseCrypto');
  if (!crypto)
    throw new Error(
      'Esta versión requiere el módulo nativo de licencias. Actualiza Nova App.',
    );
  return crypto;
}
