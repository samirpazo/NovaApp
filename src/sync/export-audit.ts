import { api } from '@/lib/api';
import { storage } from '@/lib/storage';

const PENDING_EXPORTS_KEY = 'nova.audit.pending_exports';

export interface PendingExportAudit {
  id: string;
  moduleName: string;
  format: 'csv' | 'json';
  rowCount: number;
  exportedAtUtc: string;
}

async function readPending(): Promise<PendingExportAudit[]> {
  const raw = await storage.getItem(PENDING_EXPORTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingExportAudit[]) : [];
  } catch {
    return [];
  }
}

async function writePending(entries: PendingExportAudit[]): Promise<void> {
  if (entries.length === 0) {
    await storage.removeItem(PENDING_EXPORTS_KEY);
  } else {
    await storage.setItem(PENDING_EXPORTS_KEY, JSON.stringify(entries));
  }
}

/**
 * Registra una exportación ejecutada en NovaApp (incluyendo offline) sin PII.
 * Se persiste localmente y se envía a `/SecAuditLog/ClientExport` apenas haya red.
 */
export async function recordExportAudit(
  moduleName: string,
  format: 'csv' | 'json',
  rowCount: number,
): Promise<void> {
  const entry: PendingExportAudit = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    moduleName: moduleName.trim().slice(0, 128) || 'NovaAppExport',
    format,
    rowCount: Math.max(0, Math.floor(rowCount)),
    exportedAtUtc: new Date().toISOString(),
  };

  const current = await readPending();
  await writePending([...current, entry]);
  await flushPendingExportAudits();
}

export async function flushPendingExportAudits(): Promise<number> {
  const queue = await readPending();
  if (queue.length === 0) return 0;

  const remaining: PendingExportAudit[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      await api.post(
        '/SecAuditLog/ClientExport',
        {
          ModuleName: item.moduleName,
          Format: item.format,
          RowCount: item.rowCount,
        },
        { timeout: 3500 },
      );
      flushed++;
    } catch {
      remaining.push(item);
    }
  }

  await writePending(remaining);
  return flushed;
}
