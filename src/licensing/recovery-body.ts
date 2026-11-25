import {
  SYNC_ACCESS,
  SYNC_RESOURCES,
  SyncPushChangeSchema,
  type SyncPushChange,
} from '@/contracts/sync';
import { orderAndChunkPushChanges } from '@/sync/push-batches';

function hasPendingFile(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPendingFile);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, item]) =>
      ((key === 'PendingFile' || key === 'PendingSignatureFile') &&
        item != null) ||
      hasPendingFile(item),
  );
}

/** Produce bytes de un único lote; no carga archivos ni altera filas locales. */
export function recoveryBody(
  input: SyncPushChange[],
  branchId?: number,
): string {
  if (input.length < 1)
    throw new Error('No hay cambios pendientes de negocio para recuperar.');
  if (input.length > 500)
    throw new Error(
      'Hay más de 500 cambios. Exporta el respaldo completo para que soporte prepare la recuperación por dependencias.',
    );
  const changes = input.map((change) => SyncPushChangeSchema.parse(change));
  for (const change of changes) {
    if (SYNC_ACCESS[change.Resource] === 'ReadOnly')
      throw new Error('La recuperación no modifica catálogos de solo lectura.');
    if (
      change.Resource === SYNC_RESOURCES.OagTechnicalVisit &&
      change.Operation !== 'D' &&
      change.Data
    ) {
      if (
        !('Snapshot' in change.Data) ||
        typeof change.Data.Snapshot !== 'string'
      )
        throw new Error('La visita no contiene un snapshot válido.');
      if (hasPendingFile(JSON.parse(change.Data.Snapshot)))
        throw new Error(
          'Hay firmas o evidencias con cargas pendientes. Soporte debe autorizar cada archivo antes de preparar el lote; no se crearán archivos automáticamente.',
        );
    }
  }
  return JSON.stringify({
    BranchId: branchId,
    Changes: orderAndChunkPushChanges(changes)[0],
  });
}
