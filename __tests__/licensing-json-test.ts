import { LicenseMyStatusSchema } from '@/contracts/license';
import { parseLicenseJson } from '@/licensing/json';

describe('frontera JSON de licencias', () => {
  it('admite objetos anidados, arrays y claves iguales en objetos distintos', () => {
    const expected = { a: { x: 1 }, b: [{ x: 2 }], s: '"{}' };
    expect(parseLicenseJson(JSON.stringify(expected))).toEqual(expected);
  });
  it.each([
    '{"Version":1,"Version":2}',
    '{"Version":1,"\\u0056ersion":2}',
    '{"a":{"x":1,"x":2}}',
    '{"a":1,}',
  ])('rechaza duplicados incluso con escapes y JSON inválido', (input) => {
    expect(() => parseLicenseJson(input)).toThrow();
  });
});

it('exige OfflineMayContinue en el estado de licencia', () => {
  expect(() =>
    LicenseMyStatusSchema.parse({
      Enabled: true,
      Allowed: false,
      Channel: 3,
      Reason: 'authority-unavailable',
      OfflineUntilUtc: null,
    }),
  ).toThrow();
});
