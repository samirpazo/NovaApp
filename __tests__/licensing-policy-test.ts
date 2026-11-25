import {
  centralAllowsOffline,
  licenseTimeAllowed,
  validateLeaseBinding,
} from '@/licensing/policy';

const license = {
  Version: 2,
  LicenseId: '0a81365b-9325-4d34-a358-97cf95e1d283',
  Product: 'Nova',
  InstallationId: 'ae00df18-4c29-4411-adc8-1fe62cbcb9c5',
  InstallationPublicKeyPem: 'public-key',
  Revision: 1,
  Customer: 'Cliente',
  NotBeforeUtc: '2026-11-01T00:00:00Z',
  ExpiresAtUtc: '2027-11-01T00:00:00Z',
  WebSeats: 3,
  AppSeats: 3,
  MaxWebSessionsPerUser: 1,
  MaxAppDevicesPerUser: 1,
  OfflineLeaseDays: 30,
  Modules: ['OperationsAgr'],
  AllowedOptions: ['OAG_TECHNICAL_VISIT'],
};
const fingerprint = 'A'.repeat(64);
const lease = {
  Version: 1 as const,
  InstallationId: license.InstallationId,
  LicenseId: license.LicenseId,
  UsrID: 8,
  AssignmentId: 2,
  Generation: '458894e5-4439-456d-bb17-55aec29c8ec7',
  DevicePublicKeySha256: fingerprint,
  IssuedAtUtc: '2026-11-25T00:00:00Z',
  ExpiresAtUtc: '2026-12-25T00:00:00Z',
};

describe('permiso offline separado de la confianza local', () => {
  it('acepta el usuario y dispositivo contratados', () => {
    expect(validateLeaseBinding(license, lease, 8, fingerprint)).toEqual(lease);
  });
  it.each<[unknown, number, string]>([
    [{ ...lease, UsrID: 9 }, 8, fingerprint],
    [{ ...lease, DevicePublicKeySha256: 'B'.repeat(64) }, 8, fingerprint],
    [{ ...lease, ExpiresAtUtc: '2026-12-26T00:00:00Z' }, 8, fingerprint],
    [{ ...lease, Version: 2 }, 8, fingerprint],
  ])(
    'rechaza identidad, extensión o versión incompatibles',
    (input, userId, key) => {
      expect(() => validateLeaseBinding(license, input, userId, key)).toThrow();
    },
  );
  it('rechaza captura de visitas sin módulo contratado', () => {
    expect(() =>
      validateLeaseBinding({ ...license, Modules: [] }, lease, 8, fingerprint),
    ).toThrow();
  });
  it('rechaza menús ausentes, comodines, duplicados y licencia maestra antigua', () => {
    for (const input of [
      { ...license, Version: 1 },
      { ...license, AllowedOptions: [] },
      { ...license, AllowedOptions: ['*'] },
      {
        ...license,
        AllowedOptions: ['OAG_TECHNICAL_VISIT', 'OAG_TECHNICAL_VISIT'],
      },
    ])
      expect(() =>
        validateLeaseBinding(input, lease, 8, fingerprint),
      ).toThrow();
  });
  it('vence en el instante límite y detecta reloj atrasado', () => {
    const trusted = '2026-12-01T00:00:00Z';
    expect(
      licenseTimeAllowed(
        lease,
        Date.parse('2026-12-02T00:00:00Z'),
        trusted,
        trusted,
      ),
    ).toBe(true);
    expect(
      licenseTimeAllowed(
        lease,
        Date.parse(lease.ExpiresAtUtc),
        trusted,
        trusted,
      ),
    ).toBe(false);
    expect(
      licenseTimeAllowed(
        lease,
        Date.parse('2026-11-26T00:00:00Z'),
        trusted,
        trusted,
      ),
    ).toBe(false);
  });
});

describe('autoridad central y permiso offline emitido', () => {
  it('conserva offline solo cuando el servidor lo autoriza explícitamente', () => {
    const transient = {
      Enabled: true,
      Allowed: false,
      Channel: 3 as const,
      OfflineMayContinue: true,
    };
    expect(centralAllowsOffline(transient)).toBe(true);
    expect(
      centralAllowsOffline({ ...transient, OfflineMayContinue: false }),
    ).toBe(false);
    expect(centralAllowsOffline({ ...transient, Channel: 1 })).toBe(false);
    expect(centralAllowsOffline({ ...transient, Enabled: false })).toBe(false);
  });
});
