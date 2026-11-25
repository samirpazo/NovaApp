import { recoveryBody } from '@/licensing/recovery-body';
import { SyncPushChangeSchema } from '@/contracts/sync';

const syncId = '66ea8409-f593-4f3b-b35d-1f18611f3795';
const visit = SyncPushChangeSchema.parse({
  Resource: 'OagTechnicalVisit',
  SyncId: syncId,
  Operation: 'C',
  SyncVersion: '',
  Data: {
    SyncId: syncId,
    SyncVersion: '',
    SecStatus: true,
    CreateUserId: 8,
    UpdateUserId: 8,
    DeleteUserId: null,
    CreateDate: '2026-11-25T00:00:00Z',
    UpdateDate: '2026-11-25T00:00:00Z',
    DeleteDate: null,
    TviID: -2,
    TvsID: -1,
    TviPerformedDate: '2026-11-25T00:00:00Z',
    Snapshot: '{"Visit":{"TviID":-2,"TvsID":-1},"Evidences":[]}',
  },
});

describe('manifiesto de recuperación sin mutación local', () => {
  it('serializa una sola vez y conserva exactamente el snapshot', () => {
    const before = JSON.stringify(visit);
    const body = recoveryBody([visit], 2);
    expect(JSON.parse(body)).toEqual({ BranchId: 2, Changes: [visit] });
    expect(JSON.stringify(visit)).toBe(before);
    expect(recoveryBody([visit], 2)).toBe(body);
  });
  it('rechaza lotes vacíos, mayores a 500 y recursos de solo lectura', () => {
    expect(() => recoveryBody([])).toThrow();
    expect(() => recoveryBody(Array(501).fill(visit))).toThrow();
    const catalog = SyncPushChangeSchema.parse({
      Resource: 'GenDefinition',
      SyncId: syncId,
      Operation: 'D',
      Data: null,
    });
    expect(() => recoveryBody([catalog])).toThrow();
  });
  it('no carga ni convierte archivos pendientes en FilID nuevos', () => {
    if (!visit.Data) throw new Error('Fixture inválido');
    const pending = SyncPushChangeSchema.parse({
      ...visit,
      Data: {
        ...visit.Data,
        Snapshot:
          '{"Visit":{},"Evidences":[{"PendingFile":{"uri":"file:///evidencia.jpg"}}]}',
      },
    });
    expect(() => recoveryBody([pending])).toThrow('archivos');
  });
});
