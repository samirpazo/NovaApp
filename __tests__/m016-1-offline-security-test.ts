import { derivePbkdf2Sha256, pbkdf2Sha256Sync } from '@/lib/kdf';
import {
  flushPendingExportAudits,
  recordExportAudit,
} from '@/sync/export-audit';

const mockStorage = new Map<string, string>();
const mockPost = jest.fn();

jest.mock('@/lib/storage', () => ({
  storage: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
  },
}));

jest.mock('@/lib/api', () => ({
  api: {
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

describe('M016.1 Offline KDF & Export Audit', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockPost.mockReset();
  });

  it('matches RFC 6070 PBKDF2-HMAC-SHA256 test vector', () => {
    // RFC 6070 / NIST vector: password="password", salt="salt", c=1, dkLen=32
    const derived = pbkdf2Sha256Sync('password', 'salt', 1, 32);
    expect(derived).toBe(
      '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b',
    );
  });

  it('derives consistent calibrated PBKDF2-HMAC-SHA256 hashes', async () => {
    const a = await derivePbkdf2Sha256('hashed-secret', 'random-salt-16b', 1000);
    const b = await derivePbkdf2Sha256('hashed-secret', 'random-salt-16b', 1000);
    const c = await derivePbkdf2Sha256('wrong-secret', 'random-salt-16b', 1000);

    expect(a.hash).toBe(b.hash);
    expect(a.hash).not.toBe(c.hash);
    expect(a.iterations).toBe(1000);
    expect(a.hash).toHaveLength(64);
  });

  it('persists offline export audit when disconnected and flushes once online without PII', async () => {
    mockPost.mockRejectedValueOnce(new Error('Network Error'));
    await recordExportAudit('OagTechnicalVisit', 'csv', 45);

    const storedRaw = mockStorage.get('nova.audit.pending_exports');
    expect(storedRaw).toBeDefined();
    expect(storedRaw).toContain('OagTechnicalVisit');
    expect(storedRaw).toContain('"rowCount":45');

    mockPost.mockResolvedValueOnce({ data: { Succeeded: true, Data: true } });
    const flushed = await flushPendingExportAudits();

    expect(flushed).toBe(1);
    expect(mockStorage.has('nova.audit.pending_exports')).toBe(false);
    expect(mockPost).toHaveBeenLastCalledWith(
      '/SecAuditLog/ClientExport',
      {
        ModuleName: 'OagTechnicalVisit',
        Format: 'csv',
        RowCount: 45,
      },
      { timeout: 3500 },
    );
  });
});
