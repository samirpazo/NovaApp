import fetchLocalChanges from '@nozbe/watermelondb/sync/impl/fetchLocal';
import { DateTime } from 'luxon';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { useAuthStore } from '@/auth/store';
import {
  getActiveDatabase,
  getActiveIdentityKey,
  isActiveIdentity,
} from '@/database';
import { API_URL } from '@/lib/api';
import { getSyncConnection, isConfiguredApiConnection } from '@/sync/config';
import { conflictForChange, getSyncConflicts } from '@/sync/conflicts';
import { pushChangesFrom } from '@/sync/push-changes';
import { recoveryBody } from '@/licensing/recovery-body';

export interface LicenseRecoveryManifest {
  Version: 1;
  ApiUrl: string;
  UsrID: number;
  Path: '/sync/push?contractVersion=2';
  Method: 'POST';
  Body: string;
  BodySha256: string;
  IdempotencyKey: string;
  ChangeCount: number;
  PreparedAtUtc: string;
  RequiresReconciliation: true;
}

export async function prepareLicenseRecovery(): Promise<LicenseRecoveryManifest> {
  const identity = getActiveIdentityKey();
  const userId = useAuthStore.getState().Session?.User.UsrID;
  if (!identity || !userId || useAuthStore.getState().IsLoading)
    throw new Error(
      'Abre los datos locales de tu cuenta antes de preparar el manifiesto.',
    );
  const database = getActiveDatabase();
  const connection = await getSyncConnection();
  if (!connection || !isConfiguredApiConnection(connection))
    throw new Error(
      'La conexión guardada no corresponde al servidor de esta app.',
    );
  const local = await fetchLocalChanges(database);
  const conflicts = await getSyncConflicts(database);
  const changes = pushChangesFrom({
    changes: local.changes,
    lastPulledAt: 0,
  }).map((change) => {
    const conflict = conflictForChange(conflicts, change);
    if (conflict && !conflict.KeepLocal)
      throw new Error(
        'Hay conflictos sin decisión. Renueva la licencia o solicita soporte antes de recuperar este lote.',
      );
    return conflict?.KeepLocal ? { ...change, Force: true } : change;
  });
  const body = recoveryBody(changes, connection?.BranchId);
  const hash = (
    await digestStringAsync(CryptoDigestAlgorithm.SHA256, body)
  ).toUpperCase();
  if (
    !isActiveIdentity(identity) ||
    useAuthStore.getState().Session?.User.UsrID !== userId
  )
    throw new Error('La cuenta cambió durante la preparación del manifiesto.');
  return {
    Version: 1,
    ApiUrl: API_URL,
    UsrID: userId,
    Path: '/sync/push?contractVersion=2',
    Method: 'POST',
    Body: body,
    BodySha256: hash,
    IdempotencyKey: `license-recovery:${hash}`,
    ChangeCount: changes.length,
    PreparedAtUtc: DateTime.utc().toISO() ?? '',
    RequiresReconciliation: true,
  };
}

/** Exportar no significa enviar ni confirmar cambios; la cola local permanece intacta. */
export async function exportLicenseRecovery(
  manifest: LicenseRecoveryManifest,
): Promise<void> {
  if (
    useAuthStore.getState().IsLoading ||
    useAuthStore.getState().Session?.User.UsrID !== manifest.UsrID
  )
    throw new Error('El manifiesto pertenece a otra cuenta.');
  const name = `nova-recuperacion-${manifest.BodySha256.slice(0, 12)}.json`;
  const contents = JSON.stringify(manifest, null, 2);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(
      new Blob([contents], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (!(await Sharing.isAvailableAsync()))
    throw new Error('No se puede compartir el manifiesto en este dispositivo.');
  const directory = new Directory(Paths.cache, 'nova-app', 'license-recovery');
  directory.create({ intermediates: true, idempotent: true });
  const target = new File(directory, name);
  target.create({ intermediates: true, overwrite: true });
  target.write(contents);
  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Manifiesto de recuperación autorizado',
  });
}
