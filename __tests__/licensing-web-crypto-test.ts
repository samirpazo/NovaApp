import { licenseCrypto } from '@/licensing/crypto.web';

const webcrypto: Crypto = jest.requireActual('crypto').webcrypto;

const encoder = new TextEncoder();
function base64(value: ArrayBuffer | Uint8Array): string {
  return btoa(
    Array.from(new Uint8Array(value), (byte) => String.fromCharCode(byte)).join(
      '',
    ),
  );
}
function encoded(value: string): string {
  return base64(new TextEncoder().encode(value))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function fixture(payload: string) {
  const pair = await webcrypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const der = await webcrypto.subtle.exportKey('spki', pair.publicKey);
  const pem = `-----BEGIN PUBLIC KEY-----\n${base64(der)}\n-----END PUBLIC KEY-----`;
  const input = `${encoded('{"alg":"ES256","typ":"JWT","kid":"test"}')}.${encoded(payload)}`;
  const signature = await webcrypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    pair.privateKey,
    encoder.encode(input),
  );
  return {
    document: `${input}.${base64(signature).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')}`,
    pem,
    der,
  };
}

describe('ES256 del adaptador web', () => {
  const priorCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const priorIndexedDb = Object.getOwnPropertyDescriptor(
    globalThis,
    'indexedDB',
  );
  beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: webcrypto,
    });
    // Verificar documentos no abre IndexedDB; la persistencia requiere su prueba real de navegador.
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {},
    });
  });
  afterAll(() => {
    if (priorCrypto) Object.defineProperty(globalThis, 'crypto', priorCrypto);
    else Reflect.deleteProperty(globalThis, 'crypto');
    if (priorIndexedDb)
      Object.defineProperty(globalThis, 'indexedDB', priorIndexedDb);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  it('verifica firma P1363 y huella SPKI DER', async () => {
    const input = await fixture('{"Version":1}');
    expect(await licenseCrypto().verify(input.document, input.pem)).toBe(
      '{"Version":1}',
    );
    const hash = Array.from(
      new Uint8Array(await webcrypto.subtle.digest('SHA-256', input.der)),
      (byte) => byte.toString(16).padStart(2, '0'),
    )
      .join('')
      .toUpperCase();
    expect(await licenseCrypto().fingerprint(input.pem)).toBe(hash);
  });
  it('rechaza contenido alterado y propiedades duplicadas aunque estén firmadas', async () => {
    const input = await fixture('{"Version":1}');
    const parts = input.document.split('.');
    parts[1] = encoded('{"Version":2}');
    await expect(
      licenseCrypto().verify(parts.join('.'), input.pem),
    ).rejects.toThrow();
    const duplicate = await fixture('{"Version":1,"Version":2}');
    await expect(
      licenseCrypto().verify(duplicate.document, duplicate.pem),
    ).rejects.toThrow();
  });
  it('rechaza plataforma sin almacenamiento de claves', () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: undefined,
    });
    expect(() => licenseCrypto()).toThrow();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {},
    });
  });
});
