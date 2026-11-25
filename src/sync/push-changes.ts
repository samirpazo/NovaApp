import type { DirtyRaw } from '@nozbe/watermelondb';
import type {
  SyncPushArgs,
  SyncTableChangeSet,
} from '@nozbe/watermelondb/sync';
import {
  SYNC_RESOURCES,
  SYNC_ACCESS,
  SyncPushChangeSchema,
  type SyncResource,
  type SyncPushChange,
} from '@/contracts/sync';

function rawData(raw: DirtyRaw): Record<string, unknown> {
  const { id: _id, _status, _changed, ...data } = raw;
  return data;
}

export function pushChangesFrom({ changes }: SyncPushArgs): SyncPushChange[] {
  const result: SyncPushChange[] = [];
  for (const resource of Object.values(SYNC_RESOURCES)) {
    const table = (
      changes as Partial<Record<SyncResource, SyncTableChangeSet>>
    )[resource];
    if (!table) continue;
    if (SYNC_ACCESS[resource] === 'ReadOnly') {
      // El servidor gobierna estos catálogos: la app no los edita y sus restos
      // locales se descartan en lugar de bloquear el Push.
      continue;
    }
    for (const raw of table.created) {
      result.push(
        SyncPushChangeSchema.parse({
          Resource: resource,
          SyncId: String(raw.SyncId),
          Operation: 'C',
          SyncVersion: String(raw.SyncVersion || ''),
          Data: rawData(raw),
        }),
      );
    }
    for (const raw of table.updated) {
      result.push(
        SyncPushChangeSchema.parse({
          Resource: resource,
          SyncId: String(raw.SyncId),
          Operation: 'U',
          SyncVersion: String(raw.SyncVersion || ''),
          Data: rawData(raw),
        }),
      );
    }
    for (const SyncId of table.deleted) {
      result.push(
        SyncPushChangeSchema.parse({
          Resource: resource,
          SyncId,
          Operation: 'D',
          Data: null,
        }),
      );
    }
  }
  return result;
}
