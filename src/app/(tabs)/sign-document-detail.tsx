import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Nfc,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { DateTime } from 'luxon';

import { useAuthStore } from '@/auth/store';
import { NButton, NText, NTextarea } from '@/components/forms';
import {
  SIGN_DOC_STATUS,
  type SignDocumentItem,
  type SignDocumentManifest,
} from '@/contracts/general/sign-document';
import { dnieSigner, type DnieStageEvent } from '@/lib/dnie-signer';
import { signDocumentService } from '@/services/general/sign-document-service';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = DateTime.fromISO(iso);
  return dt.isValid ? dt.setLocale('es-PE').toFormat('dd/MM/yyyy HH:mm') : '—';
}

export default function SignDocumentDetailScreen() {
  const router = useRouter();
  const { guid } = useLocalSearchParams<{ guid?: string }>();
  const userDni = (useAuthStore((s) => s.Session?.User.PrsDocumentNumber) ?? '').trim();

  const [doc, setDoc] = useState<SignDocumentItem | null>(null);
  const [manifest, setManifest] = useState<SignDocumentManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // CAN / PIN / NFC signing state
  const [hasSavedCan, setHasSavedCan] = useState(false);
  const [canInput, setCanInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [signing, setSigning] = useState(false);
  const [stage, setStage] = useState<DnieStageEvent | null>(null);
  const [pendingUploadPath, setPendingUploadPath] = useState<string | null>(null);
  const [uploadingRetry, setUploadingRetry] = useState(false);

  // Reject modal state
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const nfcSupported = dnieSigner.isSupported();

  const load = useCallback(async () => {
    if (!guid) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await signDocumentService.getByGuid(guid);
      setDoc(detail);

      const isActive =
        detail.SgdStatus === SIGN_DOC_STATUS.Pending ||
        detail.SgdStatus === SIGN_DOC_STATUS.InProgress;

      if (isActive) {
        try {
          const m = await signDocumentService.getManifest(guid);
          setManifest(m);
          if (nfcSupported) {
            const saved = await dnieSigner.hasSavedCan(m.Dni);
            setHasSavedCan(saved);
          }
          const cachedSigned = await signDocumentService.hasPendingUpload(
            m.TurnGuid,
          );
          setPendingUploadPath(cachedSigned);
        } catch {
          // Not this user's active turn; keep detail read-only
          setManifest(null);
        }
      } else {
        setManifest(null);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar el documento.',
      );
    } finally {
      setLoading(false);
    }
  }, [guid, nfcSupported]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void dnieSigner.setScreenSecure(signModalOpen);
    return () => {
      void dnieSigner.setScreenSecure(false);
    };
  }, [signModalOpen]);

  useEffect(() => {
    const unsub = dnieSigner.onStageChange((event) => setStage(event));
    return unsub;
  }, []);

  const handleStartSign = async () => {
    if (!manifest || !guid) return;
    setError(null);

    if (!hasSavedCan && !/^\d{6}$/.test(canInput.trim())) {
      setError('Ingresa el CAN de 6 dígitos que figura en tu DNIe.');
      return;
    }
    if (!/^\d{6}$/.test(pinInput.trim())) {
      setError('Ingresa tu PIN de 6 dígitos.');
      return;
    }

    const nfcStatus = await dnieSigner.getNfcStatus();
    if (!nfcStatus.available) {
      setError('Este dispositivo no cuenta con NFC.');
      return;
    }
    if (!nfcStatus.enabled) {
      setError('Activa NFC en los ajustes del teléfono antes de firmar.');
      await dnieSigner.openNfcSettings();
      return;
    }

    setSigning(true);
    setStage({ stage: 0, label: 'Descargando documento desde Nova...' });

    try {
      if (!hasSavedCan && /^\d{6}$/.test(canInput.trim())) {
        await dnieSigner.saveCan(manifest.Dni, canInput.trim());
        setHasSavedCan(true);
      }

      const inputPath = await signDocumentService.downloadTurnPdf(
        guid,
        manifest.TurnGuid,
      );
      const outputPath = await signDocumentService.signedOutputPath(
        manifest.TurnGuid,
      );

      setStage({
        stage: 0,
        label: 'Acerca tu DNIe a la parte posterior del teléfono y mantenlo quieto',
      });

      const signed = await dnieSigner.signPdf({
        inputPath,
        outputPath,
        expectedDni: manifest.Dni,
        can: hasSavedCan ? undefined : canInput.trim(),
        pin: pinInput.trim(),
        page: manifest.Placement.Page,
        x: manifest.Placement.X,
        y: manifest.Placement.Y,
        width: manifest.Placement.Width,
        height: manifest.Placement.Height,
        angle: manifest.Placement.Angle,
        maxInputBytes: manifest.MaxInputBytes,
        maxOutputBytes: manifest.MaxOutputBytes,
      });

      setPinInput('');
      setCanInput('');
      setPendingUploadPath(`file://${signed.outputPath}`);
      setStage({ stage: 4, label: 'Entregando PDF firmado a Nova...' });

      const receipt = await signDocumentService.uploadSignedPdf(
        guid,
        manifest.TurnGuid,
        `file://${signed.outputPath}`,
      );

      setPendingUploadPath(null);
      setSignModalOpen(false);
      setSuccessMsg(
        `Documento firmado correctamente (Turno ${receipt.SignerOrder} de ${receipt.SignerCount}).`,
      );
      await load();
    } catch (err) {
      setPinInput('');
      setError(
        err instanceof Error ? err.message : 'No se pudo completar la firma.',
      );
    } finally {
      setSigning(false);
      setStage(null);
    }
  };

  const handleRetryUpload = async () => {
    if (!manifest || !guid || !pendingUploadPath) return;
    setUploadingRetry(true);
    setError(null);
    try {
      const receipt = await signDocumentService.uploadSignedPdf(
        guid,
        manifest.TurnGuid,
        pendingUploadPath,
      );
      setPendingUploadPath(null);
      setSuccessMsg(
        `PDF firmado entregado a Nova (Turno ${receipt.SignerOrder} de ${receipt.SignerCount}).`,
      );
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo reenviar el PDF firmado.',
      );
    } finally {
      setUploadingRetry(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!guid) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      setError('Escribe un motivo de rechazo (mínimo 3 caracteres).');
      return;
    }
    setRejecting(true);
    setError(null);
    try {
      await signDocumentService.reject(guid, trimmed);
      setRejectModalOpen(false);
      setRejectReason('');
      setSuccessMsg('Documento rechazado correctamente.');
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo rechazar el documento.',
      );
    } finally {
      setRejecting(false);
    }
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator size="small" color="#002aff" />
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 py-3" contentContainerClassName="gap-3 pb-8">
      <View className="flex-row items-center gap-2">
        <NButton
          variant="outline"
          size="sm"
          onPress={() => router.replace('/(tabs)/sign-center' as never)}
        >
          <ArrowLeft size={14} color="#64748b" />
        </NButton>
        <Text
          className="flex-1 font-poppins-semibold text-base text-foreground"
          numberOfLines={1}
        >
          {doc?.SgdTitle || 'Detalle de documento'}
        </Text>
      </View>

      {error && (
        <View className="rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
          <Text className="font-poppins text-xs text-red-700 dark:text-red-200">
            {error}
          </Text>
        </View>
      )}

      {successMsg && (
        <View className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
          <Text className="font-poppins text-xs text-emerald-700 dark:text-emerald-200">
            {successMsg}
          </Text>
        </View>
      )}

      {doc && (
        <View className="gap-2 rounded-xl border border-border bg-card p-4">
          <Text className="font-poppins-semibold text-sm text-foreground">
            {doc.SgdTitle}
          </Text>
          {doc.SgdDescription ? (
            <Text className="font-poppins text-xs text-muted-foreground">
              {doc.SgdDescription}
            </Text>
          ) : null}
          <Text className="font-poppins text-xs text-muted-foreground">
            Archivo: {doc.SgdOriginalName || 'Documento PDF'}
          </Text>
          <Text className="font-poppins text-xs text-muted-foreground">
            Estado: {doc.SgdStatusName || '—'} · Vence: {formatDate(doc.SgdExpiresAt)}
          </Text>
          {doc.SgdRejectReason ? (
            <Text className="font-poppins text-xs text-red-600 dark:text-red-400">
              Motivo de rechazo: {doc.SgdRejectReason}
            </Text>
          ) : null}
        </View>
      )}

      {manifest && pendingUploadPath && (
        <View className="gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 dark:border-amber-800 dark:bg-amber-950/40">
          <Text className="font-poppins-semibold text-xs text-amber-900 dark:text-amber-100">
            PDF ya firmado localmente pendiente de entrega
          </Text>
          <Text className="font-poppins text-xs text-amber-800 dark:text-amber-200">
            Tu DNIe ya firmó este documento pero faltó entregarlo a Nova. Puedes
            reenviarlo sin volver a acercar el DNIe.
          </Text>
          <NButton
            variant="primary"
            isLoading={uploadingRetry}
            onPress={handleRetryUpload}
          >
            Reenviar PDF firmado
          </NButton>
        </View>
      )}

      {manifest && (
        <View className="gap-2.5 rounded-xl border border-border bg-card p-4">
          <View className="flex-row items-center gap-2">
            <ShieldCheck size={16} color="#002aff" />
            <Text className="font-poppins-semibold text-xs text-foreground">
              Tu turno de firma ({manifest.SignerOrder} de {manifest.SignerCount})
            </Text>
          </View>
          <Text className="font-poppins text-xs text-muted-foreground">
            DNI requerido: {manifest.Dni}
            {userDni && userDni !== manifest.Dni
              ? ' (No coincide con tu sesión)'
              : ''}
            {' · '}Página {manifest.Placement.Page + 1}
          </Text>

          <View className="mt-1 flex-row gap-2">
            <View className="flex-1">
              <NButton
                variant="primary"
                disabled={!nfcSupported}
                onPress={() => {
                  setError(null);
                  setPinInput('');
                  setSignModalOpen(true);
                }}
              >
                Firmar con DNIe
              </NButton>
            </View>
            <View className="flex-1">
              <NButton
                variant="destructive"
                onPress={() => {
                  setError(null);
                  setRejectModalOpen(true);
                }}
              >
                Rechazar
              </NButton>
            </View>
          </View>

          {hasSavedCan && (
            <NButton
              variant="outline"
              size="sm"
              onPress={async () => {
                await dnieSigner.deleteCan(manifest.Dni);
                setHasSavedCan(false);
              }}
            >
              Cambiar CAN guardado
            </NButton>
          )}
        </View>
      )}

      {doc && doc.Signers.length > 0 && (
        <View className="gap-2 rounded-xl border border-border bg-card p-4">
          <Text className="font-poppins-semibold text-xs text-muted-foreground">
            Flujo de firmantes
          </Text>
          {doc.Signers.map((s) => (
            <View
              key={s.TurnGuid}
              className="flex-row items-center justify-between border-t border-border pt-2"
            >
              <View className="flex-1 pr-2">
                <Text className="font-poppins-medium text-xs text-foreground">
                  Turno {s.Order}: {s.PrsFullName || `DNI ${s.Dni}`}
                </Text>
                <Text className="font-poppins text-[11px] text-muted-foreground">
                  DNI {s.Dni}
                  {s.SignedAt ? ` · ${formatDate(s.SignedAt)}` : ''}
                </Text>
              </View>
              {s.Status === SIGN_DOC_STATUS.Signed ? (
                <CheckCircle2 size={16} color="#16a34a" />
              ) : s.Status === SIGN_DOC_STATUS.Rejected ? (
                <XCircle size={16} color="#dc2626" />
              ) : (
                <Clock size={16} color="#d97706" />
              )}
            </View>
          ))}
        </View>
      )}

      {/* Modal de firma NFC + PIN */}
      <Modal
        visible={signModalOpen}
        transparent
        animationType="slide"
        onRequestClose={async () => {
          if (signing) await dnieSigner.cancel();
          setSignModalOpen(false);
        }}
      >
        <View className="flex-1 justify-end bg-black/50">
          <View className="gap-3 rounded-t-2xl bg-card p-5">
            <View className="flex-row items-center gap-2">
              <Nfc size={20} color="#002aff" />
              <Text className="font-poppins-semibold text-base text-foreground">
                Firmar con DNIe (NFC)
              </Text>
            </View>

            {!hasSavedCan && (
              <NText
                label="CAN del DNIe (6 dígitos, se guarda cifrado)"
                value={canInput}
                onChange={(t) =>
                  setCanInput(t.replace(/[^\d]/g, '').slice(0, 6))
                }
                keyboardType="number-pad"
                editable={!signing}
                placeholder="Ej. 123456"
              />
            )}

            <NText
              label="PIN de firma digital (6 dígitos, nunca se guarda)"
              value={pinInput}
              onChange={(t) =>
                setPinInput(t.replace(/[^\d]/g, '').slice(0, 6))
              }
              keyboardType="number-pad"
              secureTextEntry
              editable={!signing}
              placeholder="••••••"
            />

            {stage && (
              <View className="flex-row items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/40">
                <ActivityIndicator size="small" color="#002aff" />
                <Text className="flex-1 font-poppins text-xs text-blue-900 dark:text-blue-100">
                  {stage.label}
                </Text>
              </View>
            )}

            <View className="mt-1 flex-row gap-2">
              <View className="flex-1">
                <NButton
                  variant="outline"
                  onPress={async () => {
                    if (signing) await dnieSigner.cancel();
                    setPinInput('');
                    setSignModalOpen(false);
                  }}
                >
                  Cancelar
                </NButton>
              </View>
              <View className="flex-1">
                <NButton
                  variant="primary"
                  isLoading={signing}
                  onPress={handleStartSign}
                >
                  Iniciar NFC
                </NButton>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de rechazo con motivo obligatorio */}
      <Modal
        visible={rejectModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !rejecting && setRejectModalOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/50 p-5">
          <View className="w-full max-w-md gap-3 rounded-2xl bg-card p-5">
            <Text className="font-poppins-semibold text-base text-foreground">
              Rechazar documento
            </Text>
            <Text className="font-poppins text-xs text-muted-foreground">
              Indica el motivo del rechazo. El solicitante verá esta observación
              en Nova Web.
            </Text>
            <NTextarea
              label="Motivo de rechazo (obligatorio)"
              value={rejectReason}
              onChange={setRejectReason}
              placeholder="Ej. Monto incorrecto o falta anexo..."
              editable={!rejecting}
            />
            <View className="flex-row gap-2">
              <View className="flex-1">
                <NButton
                  variant="outline"
                  disabled={rejecting}
                  onPress={() => setRejectModalOpen(false)}
                >
                  Volver
                </NButton>
              </View>
              <View className="flex-1">
                <NButton
                  variant="destructive"
                  isLoading={rejecting}
                  onPress={handleConfirmReject}
                >
                  Confirmar rechazo
                </NButton>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
