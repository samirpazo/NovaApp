import type { LicenseCrypto } from './crypto.types';
import { parseLicenseJson } from './json';
import { LicenseHeaderSchema } from '@/contracts/license';
export type { LicenseCrypto } from './crypto.types';

const algorithm = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const signing = { name: 'ECDSA', hash: 'SHA-256' } as const;
const keys = new Map<string, Promise<CryptoKeyPair>>();
let database: Promise<IDBDatabase> | null = null;

function requirePlatform(): SubtleCrypto {
  if (!globalThis.crypto?.subtle || typeof indexedDB === 'undefined')
    throw new Error(
      'Este navegador necesita HTTPS, WebCrypto e IndexedDB para licencias offline.',
    );
  return globalThis.crypto.subtle;
}

function openKeys(): Promise<IDBDatabase> {
  requirePlatform();
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('nova-license-device-keys', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('keys'))
        request.result.createObjectStore('keys');
    };
    request.onerror = () => {
      database = null;
      reject(
        request.error ?? new Error('No se pudo abrir el almacén de claves.'),
      );
    };
    request.onblocked = () => {
      database = null;
      reject(
        new Error(
          'Cierra las otras pestañas para actualizar el almacén de claves.',
        ),
      );
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = null;
        keys.clear();
      };
      resolve(request.result);
    };
  });
  return database;
}

function checkedKeys(value: unknown): CryptoKeyPair {
  if (
    !value ||
    typeof value !== 'object' ||
    !('privateKey' in value) ||
    !('publicKey' in value)
  )
    throw new Error('El registro de la clave de dispositivo es inválido.');
  const { privateKey, publicKey } = value;
  if (
    !(privateKey instanceof CryptoKey) ||
    !(publicKey instanceof CryptoKey) ||
    privateKey.type !== 'private' ||
    privateKey.extractable ||
    publicKey.type !== 'public' ||
    privateKey.algorithm.name !== 'ECDSA' ||
    publicKey.algorithm.name !== 'ECDSA' ||
    (privateKey.algorithm as EcKeyAlgorithm).namedCurve !== 'P-256' ||
    (publicKey.algorithm as EcKeyAlgorithm).namedCurve !== 'P-256' ||
    !privateKey.usages.includes('sign') ||
    !publicKey.usages.includes('verify')
  )
    throw new Error(
      'El navegador no conservó una clave P-256 privada no exportable.',
    );
  return { privateKey, publicKey };
}

async function deviceKeys(scope: string): Promise<CryptoKeyPair> {
  requirePlatform();
  if (!/^[a-fA-F0-9]{64}$/.test(scope))
    throw new Error('Cuenta de licencia inválida.');
  const cached = keys.get(scope);
  if (cached) return cached;
  const operation = (async () => {
    const db = await openKeys();
    const stored = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('keys', 'readonly');
      const request = tx.objectStore('keys').get(scope);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (stored !== undefined) return checkedKeys(stored);
    const generated = await requirePlatform().generateKey(algorithm, false, [
      'sign',
      'verify',
    ]);
    checkedKeys(generated);
    // La segunda lectura bajo transacción evita sustituir la clave creada por otra pestaña.
    return new Promise<CryptoKeyPair>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      const store = tx.objectStore('keys');
      const read = store.get(scope);
      let selected: CryptoKeyPair;
      read.onsuccess = () => {
        try {
          selected =
            read.result === undefined ? generated : checkedKeys(read.result);
          if (read.result === undefined) store.add(selected, scope);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.oncomplete = () => resolve(selected);
      tx.onerror = () =>
        reject(
          tx.error ??
            new Error('No se pudo persistir la clave de dispositivo.'),
        );
      tx.onabort = () =>
        reject(
          tx.error ??
            new Error('No se pudo persistir la clave de dispositivo.'),
        );
    });
  })();
  keys.set(scope, operation);
  try {
    return await operation;
  } catch (error) {
    keys.delete(scope);
    throw error;
  }
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value))
    throw new Error('Codificación JWS inválida.');
  const encoded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(encoded + '='.repeat((4 - (encoded.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (
    base64(bytes).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_') !==
    value
  )
    throw new Error('Codificación JWS no canónica.');
  return bytes;
}

function publicBytes(pem: string): Uint8Array<ArrayBuffer> {
  if (
    pem.length > 8192 ||
    !/^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----\s*$/.test(pem)
  )
    throw new Error('Clave pública inválida.');
  const encoded = pem
    .replace('-----BEGIN PUBLIC KEY-----', '')
    .replace('-----END PUBLIC KEY-----', '')
    .replace(/\s/g, '');
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  const prefix = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02,
    0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03,
    0x42, 0x00,
  ];
  if (
    bytes.length !== 91 ||
    !prefix.every((byte, index) => bytes[index] === byte)
  )
    throw new Error('Solo se admiten claves públicas P-256 SPKI.');
  return bytes;
}

const webCrypto: LicenseCrypto = {
  async publicKey(scope) {
    const pair = await deviceKeys(scope);
    const der = new Uint8Array(
      await requirePlatform().exportKey('spki', pair.publicKey),
    );
    const lines = base64(der).match(/.{1,64}/g) ?? [];
    return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`;
  },
  async fingerprint(pem) {
    const digest = new Uint8Array(
      await requirePlatform().digest('SHA-256', publicBytes(pem)),
    );
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  },
  async sign(scope, challenge) {
    if (!challenge || challenge.length > 1024)
      throw new Error('Reto de dispositivo inválido.');
    const pair = await deviceKeys(scope);
    const signature = new Uint8Array(
      await requirePlatform().sign(
        signing,
        pair.privateKey,
        new TextEncoder().encode(challenge),
      ),
    );
    if (signature.length !== 64)
      throw new Error('El navegador no produjo una firma ES256 P1363.');
    return base64(signature);
  },
  async verify(document, pem) {
    if (!document || document.length > 65536)
      throw new Error('Documento JWS inválido.');
    const parts = document.split('.');
    if (parts.length !== 3) throw new Error('Documento JWS inválido.');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    LicenseHeaderSchema.parse(
      parseLicenseJson(decoder.decode(base64Url(parts[0]))),
    );
    const signature = base64Url(parts[2]);
    if (signature.length !== 64) throw new Error('Firma ES256 inválida.');
    const key = await requirePlatform().importKey(
      'spki',
      publicBytes(pem),
      algorithm,
      false,
      ['verify'],
    );
    const valid = await requirePlatform().verify(
      signing,
      key,
      signature,
      new TextEncoder().encode(parts[0] + '.' + parts[1]),
    );
    if (!valid) throw new Error('La firma de licencia no es válida.');
    const payload = decoder.decode(base64Url(parts[1]));
    parseLicenseJson(payload);
    return payload;
  },
};

export function licenseCrypto(): LicenseCrypto {
  requirePlatform();
  return webCrypto;
}
