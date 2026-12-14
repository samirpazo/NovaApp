import { create } from 'zustand';
import { DateTime } from 'luxon';
import { digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import { useAuthStore } from '@/auth/store';
import { readLicenseRecord, saveLicenseRecord } from '@/licensing/storage';
import { api, API_URL, getApiErrorMessage } from '@/lib/api';
import {
  LicenseChallengeResponseSchema,
  LicenseHeaderSchema,
  LicenseLeaseResponseSchema,
  LicensePayloadSchema,
  LicenseStatusResponseSchema,
  type StoredLicense,
  type OfflineLease,
} from '@/contracts/license';
import { licenseCrypto } from '@/licensing/crypto';
import { parseLicenseJson } from '@/licensing/json';
import {
  centralAllowsOffline,
  licenseTimeAllowed,
  validateLeaseBinding,
} from '@/licensing/policy';

export const LICENSE_ENFORCEMENT =
  process.env.EXPO_PUBLIC_LICENSE_ENFORCEMENT === 'true';
const DAY_MS = 86_400_000;
let generation = 0;
let activeScope: string | null = null;
let activeUser: number | null = null;
let currentLease: OfflineLease | null = null;
let currentRecord: StoredLicense | null = null;
let currentAllowedOptions: string[] = [];
let lastAttemptMs = 0;
let initializing: Promise<void> | null = null;
let renewing: Promise<void> | null = null;
let maxObservedMs = 0;
let serverDenied = false;
let offlineNotice: string | null = null;

interface LicenseState {
  State: 'disabled' | 'checking' | 'valid' | 'blocked';
  ExpiresAtUtc: string | null;
  Message: string | null;
  AllowedOptions: string[];
}
export const useLicenseStore = create<LicenseState>(() => ({
  State: LICENSE_ENFORCEMENT ? 'checking' : 'disabled',
  ExpiresAtUtc: null,
  Message: null,
  AllowedOptions: [],
}));

function now(): number {
  return DateTime.utc().toMillis();
}
function isCurrent(expected: number, userId: number): boolean {
  return (
    expected === generation &&
    useAuthStore.getState().Session?.User.UsrID === userId
  );
}

function header(document: string) {
  if (document.length > 65536)
    throw new Error('Archivo de licencia demasiado grande.');
  const parts = document.split('.');
  if (
    parts.length !== 3 ||
    !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))
  )
    throw new Error('Formato de licencia inválido.');
  for (const part of parts) {
    const encoded = part.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(encoded + '='.repeat((4 - (encoded.length % 4)) % 4));
    if (
      btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_') !==
      part
    )
      throw new Error('Codificación JWS no canónica.');
  }
  // El header solo elige una clave pública fijada en el build; la firma se verifica después.
  const encoded = parts[0].replace(/-/g, '+').replace(/_/g, '/');
  return LicenseHeaderSchema.parse(
    parseLicenseJson(
      atob(encoded + '='.repeat((4 - (encoded.length % 4)) % 4)),
    ),
  );
}

async function verifiedLease(
  record: StoredLicense,
  userId: number,
  scope: string,
): Promise<{ lease: OfflineLease; allowedOptions: string[] }> {
  const crypto = licenseCrypto();
  const keysInput: unknown = JSON.parse(
    process.env.EXPO_PUBLIC_LICENSE_KEYS_JSON ?? '{}',
  );
  if (!keysInput || typeof keysInput !== 'object' || Array.isArray(keysInput))
    throw new Error('No se configuraron las claves públicas del proveedor.');
  const providerHeader = header(record.LicenseDocument);
  if (providerHeader.typ !== 'JWT' && providerHeader.typ !== 'nova-license')
    throw new Error('Tipo de licencia del proveedor no admitido.');
  const pinnedKey = Object.entries(keysInput).find(
    ([kid]) => kid === providerHeader.kid,
  )?.[1];
  if (
    typeof pinnedKey !== 'string' ||
    !pinnedKey.startsWith('-----BEGIN PUBLIC KEY-----')
  )
    throw new Error(
      'La clave del proveedor no es de confianza. Actualiza Nova App.',
    );
  const license = LicensePayloadSchema.parse(
    parseLicenseJson(await crypto.verify(record.LicenseDocument, pinnedKey)),
  );
  const leaseHeader = header(record.Document);
  if (
    leaseHeader.typ !== 'nova-offline-lease' ||
    leaseHeader.kid !== license.InstallationId
  )
    throw new Error(
      'El emisor del permiso offline no corresponde a la instalación.',
    );
  const leaseInput: unknown = parseLicenseJson(
    await crypto.verify(record.Document, license.InstallationPublicKeyPem),
  );
  const publicKey = await crypto.publicKey(scope);
  const fingerprint = await crypto.fingerprint(publicKey);
  return {
    lease: validateLeaseBinding(license, leaseInput, userId, fingerprint),
    allowedOptions: license.AllowedOptions,
  };
}

function updateState(message?: string): void {
  if (!LICENSE_ENFORCEMENT) return;
  const allowed =
    !serverDenied &&
    !!currentLease &&
    !!currentRecord &&
    licenseTimeAllowed(
      currentLease,
      now(),
      currentRecord.LastServerUtc,
      DateTime.fromMillis(
        Math.max(
          maxObservedMs,
          DateTime.fromISO(currentRecord.LastObservedUtc).toMillis(),
        ),
      )
        .toUTC()
        .toISO() ?? '',
    );
  useLicenseStore.setState({
    State: allowed ? 'valid' : 'blocked',
    AllowedOptions: allowed ? currentAllowedOptions : [],
    ExpiresAtUtc: currentLease?.ExpiresAtUtc ?? null,
    Message: allowed
      ? offlineNotice
      : (message ??
        'Conéctate para obtener o renovar la licencia de Nova App. Tus datos siguen guardados.'),
  });
}

export async function initializeLicense(userId: number): Promise<void> {
  if (!LICENSE_ENFORCEMENT) return;
  if (activeUser === userId && activeScope) {
    updateState();
    return;
  }
  if (initializing) await initializing;
  if (activeUser === userId && activeScope) {
    updateState();
    return;
  }
  const expected = ++generation;
  initializing = (async () => {
    const scope = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      `${API_URL}|${userId}`,
    );
    let record: StoredLicense | null = null;
    let lease: OfflineLease | null = null;
    let allowedOptions: string[] = [];
    let message: string | undefined;
    try {
      record = await readLicenseRecord(scope);
      if (record) {
        const verified = await verifiedLease(record, userId, scope);
        lease = verified.lease;
        allowedOptions = verified.allowedOptions;
      }
    } catch (error) {
      message =
        error instanceof Error
          ? error.message
          : 'No se pudo verificar la licencia.';
      record = null;
    }
    if (!isCurrent(expected, userId)) return;
    activeScope = scope;
    activeUser = userId;
    currentRecord = record;
    currentLease = lease;
    currentAllowedOptions = allowedOptions;
    maxObservedMs = record
      ? DateTime.fromISO(record.LastObservedUtc).toMillis()
      : 0;
    updateState(message);
  })().finally(() => {
    initializing = null;
  });
  await initializing;
}

export function resetLicenseContext(): void {
  ++generation;
  activeUser = null;
  activeScope = null;
  currentLease = null;
  currentRecord = null;
  currentAllowedOptions = [];
  maxObservedMs = 0;
  lastAttemptMs = 0;
  serverDenied = false;
  offlineNotice = null;
  useLicenseStore.setState({
    State: LICENSE_ENFORCEMENT ? 'checking' : 'disabled',
    AllowedOptions: [],
    ExpiresAtUtc: null,
    Message: null,
  });
}

export async function renewLicense(force = false): Promise<void> {
  if (!LICENSE_ENFORCEMENT) return;
  const userId = useAuthStore.getState().Session?.User.UsrID;
  if (!userId) return;
  await initializeLicense(userId);
  if (renewing) return renewing;
  const scope = activeScope;
  const expected = generation;
  if (!scope || !isCurrent(expected, userId)) return;
  if (!force && now() - lastAttemptMs < 60_000) return;
  if (
    !force &&
    currentRecord &&
    now() - DateTime.fromISO(currentRecord.LastServerUtc).toMillis() < DAY_MS &&
    useLicenseStore.getState().State === 'valid' &&
    !offlineNotice
  )
    return;
  lastAttemptMs = now();
  renewing = (async () => {
    try {
      await useAuthStore.getState().resolveServerCredential();
      if (!isCurrent(expected, userId)) return;
      const envelope = LicenseStatusResponseSchema.parse(
        (await api.get('/SecLicense/MyStatus')).data,
      );
      if (!envelope.Succeeded || !envelope.Data)
        throw new Error(
          envelope.Message ?? 'No se pudo consultar la licencia.',
        );
      if (!envelope.Data.Enabled)
        throw new Error(
          'El servidor no tiene activo el contrato de licenciamiento requerido por esta versión.',
        );
      if (!envelope.Data.Allowed || envelope.Data.Channel !== 3) {
        if (centralAllowsOffline(envelope.Data)) {
          // No restaura una denegación explícita conocida ni amplía la fecha firmada.
          offlineNotice =
            'Nova no puede renovar ni sincronizar mientras la autoridad de licencias no esté disponible. El permiso offline ya emitido conserva su fecha límite.';
          updateState(offlineNotice);
          return;
        }
        if (isCurrent(expected, userId)) {
          serverDenied = true;
          offlineNotice = null;
          useLicenseStore.setState({
            State: 'blocked',
            AllowedOptions: [],
            Message:
              'Tu cuenta no tiene una licencia app activa. Contacta al administrador. Tus datos siguen guardados.',
          });
        }
        return;
      }
      const crypto = licenseCrypto();
      const publicKey = await crypto.publicKey(scope);
      const challenge = LicenseChallengeResponseSchema.parse(
        (await api.post('/SecLicense/Challenge', { PublicKeyPem: publicKey }))
          .data,
      );
      if (!challenge.Succeeded || !challenge.Data)
        throw new Error(
          challenge.Message ?? 'No se pudo preparar el permiso offline.',
        );
      const signature = await crypto.sign(scope, challenge.Data.Challenge);
      if (!isCurrent(expected, userId)) return;
      const response = LicenseLeaseResponseSchema.parse(
        (
          await api.post('/SecLicense/Lease', {
            DeviceId: challenge.Data.DeviceId,
            Challenge: challenge.Data.Challenge,
            Signature: signature,
          })
        ).data,
      );
      if (!response.Succeeded || !response.Data)
        throw new Error(
          response.Message ?? 'No se pudo renovar el permiso offline.',
        );
      const record: StoredLicense = {
        Document: response.Data.Document,
        LicenseDocument: response.Data.LicenseDocument,
        LastServerUtc: response.Data.ServerUtc,
        LastObservedUtc: DateTime.utc().toISO() ?? '',
      };
      const verified = await verifiedLease(record, userId, scope);
      if (!isCurrent(expected, userId)) return;
      await saveLicenseRecord(scope, record);
      if (!isCurrent(expected, userId)) return;
      currentRecord = record;
      currentLease = verified.lease;
      currentAllowedOptions = verified.allowedOptions;
      maxObservedMs = now();
      serverDenied = false;
      offlineNotice = null;
      updateState();
    } catch (error) {
      if (!isCurrent(expected, userId)) return;
      updateState(getApiErrorMessage(error));
    }
  })().finally(() => {
    renewing = null;
  });
  await renewing;
}

/** Se llama antes de escribir negocio; nunca borra ni resetea el almacenamiento local. */
export async function assertLicenseWriteAllowed(): Promise<void> {
  if (!LICENSE_ENFORCEMENT) return;
  const userId = useAuthStore.getState().Session?.User.UsrID;
  if (!userId) throw new Error('Inicia sesión antes de guardar.');
  await initializeLicense(userId);
  updateState();
  const state = useLicenseStore.getState();
  if (state.State !== 'valid')
    throw new Error(
      state.Message ??
        'La licencia app no está vigente. Tus datos siguen guardados.',
    );
  maxObservedMs = Math.max(maxObservedMs, now());
  if (currentRecord && activeScope) {
    currentRecord = {
      ...currentRecord,
      LastObservedUtc: DateTime.fromMillis(maxObservedMs).toUTC().toISO() ?? '',
    };
    await saveLicenseRecord(activeScope, currentRecord);
  }
}

/** Documento ya verificado, ligado a la cuenta actual; no dispara peticiones recursivas. */
export function currentLicenseDocument(): string | null {
  if (
    !LICENSE_ENFORCEMENT ||
    !currentRecord ||
    !currentLease ||
    serverDenied ||
    activeUser !== useAuthStore.getState().Session?.User.UsrID
  )
    return null;
  if (
    !licenseTimeAllowed(
      currentLease,
      now(),
      currentRecord.LastServerUtc,
      DateTime.fromMillis(
        Math.max(
          maxObservedMs,
          DateTime.fromISO(currentRecord.LastObservedUtc).toMillis(),
        ),
      )
        .toUTC()
        .toISO() ?? '',
    )
  )
    return null;
  return currentRecord.Document;
}

/** Una concesión central caída detiene solo el tráfico sync, no la captura local vigente. */
export async function assertLicenseSyncAllowed(): Promise<void> {
  await assertLicenseWriteAllowed();
  if (LICENSE_ENFORCEMENT && offlineNotice) throw new Error(offlineNotice);
}

/**
 * Valida la licencia de Nova App durante el inicio de sesión online.
 * Si el usuario no tiene plaza App o alcanzó el límite de dispositivos,
 * lanza un error descriptivo para bloquear el ingreso desde el login.
 */
export async function ensureLicenseForOnlineLogin(
  userId: number,
): Promise<void> {
  if (!LICENSE_ENFORCEMENT) return;
  const scope = await digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    `${API_URL}|${userId}`,
  );
  try {
    const envelope = LicenseStatusResponseSchema.parse(
      (await api.get('/SecLicense/MyStatus', { timeout: 10000 })).data,
    );
    if (!envelope.Succeeded || !envelope.Data) {
      throw new Error(
        envelope.Message ?? 'No se pudo consultar la licencia del servidor.',
      );
    }
    if (!envelope.Data.Enabled) {
      throw new Error(
        'El servidor no tiene activo el contrato de licenciamiento requerido por esta versión.',
      );
    }
    if (!envelope.Data.Allowed || envelope.Data.Channel !== 3) {
      throw new Error(
        'Tu cuenta no tiene una plaza de Nova App asignada. Contacta al administrador.',
      );
    }

    const crypto = licenseCrypto();
    const publicKey = await crypto.publicKey(scope);
    const challenge = LicenseChallengeResponseSchema.parse(
      (
        await api.post(
          '/SecLicense/Challenge',
          { PublicKeyPem: publicKey },
          { timeout: 10000 },
        )
      ).data,
    );
    if (!challenge.Succeeded || !challenge.Data) {
      throw new Error(
        challenge.Message ?? 'No se pudo preparar el permiso offline.',
      );
    }
    const signature = await crypto.sign(scope, challenge.Data.Challenge);
    const response = LicenseLeaseResponseSchema.parse(
      (
        await api.post(
          '/SecLicense/Lease',
          {
            DeviceId: challenge.Data.DeviceId,
            Challenge: challenge.Data.Challenge,
            Signature: signature,
          },
          { timeout: 10000 },
        )
      ).data,
    );
    if (!response.Succeeded || !response.Data) {
      throw new Error(
        response.Message ?? 'No se pudo emitir el permiso offline.',
      );
    }

    const record: StoredLicense = {
      Document: response.Data.Document,
      LicenseDocument: response.Data.LicenseDocument,
      LastServerUtc: response.Data.ServerUtc,
      LastObservedUtc: DateTime.utc().toISO() ?? '',
    };
    const verified = await verifiedLease(record, userId, scope);
    await saveLicenseRecord(scope, record);
    activeUser = userId;
    activeScope = scope;
    currentRecord = record;
    currentLease = verified.lease;
    currentAllowedOptions = verified.allowedOptions;
    maxObservedMs = now();
    serverDenied = false;
    offlineNotice = null;
    updateState();
  } catch (error) {
    throw new Error(getApiErrorMessage(error), { cause: error });
  }
}

/**
 * Verifica localmente si el usuario tiene un permiso offline firmado y vigente
 * para permitir un reingreso sin conexión en este dispositivo.
 */
export async function verifyOfflineLicenseForUser(
  userId: number,
): Promise<{ allowed: boolean; message?: string }> {
  if (!LICENSE_ENFORCEMENT) return { allowed: true };
  try {
    const scope = await digestStringAsync(
      CryptoDigestAlgorithm.SHA256,
      `${API_URL}|${userId}`,
    );
    const record = await readLicenseRecord(scope);
    if (!record) {
      return {
        allowed: false,
        message:
          'No existe un permiso offline en este dispositivo. Conéctate a internet para iniciar sesión.',
      };
    }
    const verified = await verifiedLease(record, userId, scope);
    const ok = licenseTimeAllowed(
      verified.lease,
      now(),
      record.LastServerUtc,
      record.LastObservedUtc,
    );
    if (!ok) {
      return {
        allowed: false,
        message:
          'Tu permiso offline venció. Conéctate a internet para renovar la licencia e iniciar sesión.',
      };
    }
    return { allowed: true };
  } catch {
    return {
      allowed: false,
      message:
        'No se pudo validar el permiso offline local. Conéctate a internet para iniciar sesión.',
    };
  }
}
