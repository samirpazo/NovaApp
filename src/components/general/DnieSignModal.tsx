import { useEffect } from 'react';
import { Modal, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Check, Lock, Nfc } from 'lucide-react-native';

import { NButton, NText } from '@/components/forms';
import { Text as NUiText } from '@/components/ui/text';
import type { DnieStageEvent } from '@/lib/dnie-signer';

interface Props {
  visible: boolean;
  signing: boolean;
  hasSavedCan: boolean;
  canInput: string;
  pinInput: string;
  dni: string;
  stage: DnieStageEvent | null;
  onChangeCan: (value: string) => void;
  onChangePin: (value: string) => void;
  onStart: () => void;
  onCancel: () => void;
}

const STEPS = [
  { id: 1, label: 'Conexión NFC y canal seguro PACE' },
  { id: 2, label: 'Lectura y validación de certificado' },
  { id: 3, label: 'Verificación de PIN y firma en chip' },
  { id: 4, label: 'Verificación criptográfica y entrega' },
];

function PulsingRing({ delay, active }: { delay: number; active: boolean }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (active) {
      progress.value = 0;
      progress.value = withDelay(
        delay,
        withRepeat(
          withTiming(1, {
            duration: 1800,
            easing: Easing.out(Easing.cubic),
          }),
          -1,
          false,
        ),
      );
    } else {
      cancelAnimation(progress);
      progress.value = 0;
    }
    return () => cancelAnimation(progress);
  }, [active, delay, progress]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 0.7 + progress.value * 0.9 }],
    opacity: active ? (1 - progress.value) * 0.55 : 0,
  }));

  return (
    <Animated.View
      style={animatedStyle}
      className="absolute h-28 w-28 rounded-full border-2 border-primary"
    />
  );
}

function NfcCardHero({
  active,
  stageNumber,
}: {
  active: boolean;
  stageNumber: number;
}) {
  const floatY = useSharedValue(0);

  useEffect(() => {
    if (active && stageNumber === 0) {
      floatY.value = withRepeat(
        withTiming(-8, {
          duration: 950,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true,
      );
    } else {
      cancelAnimation(floatY);
      floatY.value = withTiming(0, { duration: 220 });
    }
    return () => cancelAnimation(floatY);
  }, [active, stageNumber, floatY]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const isCompleted = stageNumber >= 4;

  return (
    <View className="h-36 items-center justify-center">
      <PulsingRing delay={0} active={active && !isCompleted} />
      <PulsingRing delay={600} active={active && !isCompleted} />
      <PulsingRing delay={1200} active={active && !isCompleted} />

      <Animated.View
        style={cardStyle}
        className="items-center justify-center rounded-2xl border border-blue-200 bg-blue-50/90 px-4 py-3 dark:border-blue-800 dark:bg-blue-950/70"
      >
        <Svg width={92} height={58} viewBox="0 0 92 58">
          <Rect
            x={1}
            y={1}
            width={90}
            height={56}
            rx={8}
            fill={isCompleted ? '#16a34a' : '#002aff'}
          />
          <Rect
            x={10}
            y={18}
            width={16}
            height={12}
            rx={2.5}
            fill="#fde68a"
          />
          <Path
            d="M14 18 V30 M22 18 V30 M10 24 H26"
            stroke="#b45309"
            strokeWidth={0.9}
          />
          <Rect
            x={34}
            y={18}
            width={44}
            height={4}
            rx={2}
            fill="#ffffff"
            opacity={0.9}
          />
          <Rect
            x={34}
            y={27}
            width={30}
            height={3.5}
            rx={1.75}
            fill="#bfdbfe"
            opacity={0.85}
          />
          <Rect
            x={10}
            y={42}
            width={24}
            height={4}
            rx={2}
            fill="#ffffff"
            opacity={0.75}
          />
          <Circle cx={74} cy={43} r={5} fill="#ffffff" opacity={0.25} />
        </Svg>
      </Animated.View>
    </View>
  );
}

export function DnieSignModal({
  visible,
  signing,
  hasSavedCan,
  canInput,
  pinInput,
  dni,
  stage,
  onChangeCan,
  onChangePin,
  onStart,
  onCancel,
}: Props) {
  const currentStage = stage?.stage ?? 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View className="flex-1 justify-end bg-black/55">
        <View className="gap-3.5 rounded-t-3xl border-t border-border bg-card px-5 pb-6 pt-5">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
                <Nfc size={16} color="#002aff" />
              </View>
              <View>
                <Text className="font-poppins-semibold text-sm text-foreground">
                  Firma digital con DNIe
                </Text>
                <Text className="font-poppins text-[11px] text-muted-foreground">
                  DNI esperado: {dni} · Pantalla protegida
                </Text>
              </View>
            </View>
            <Lock size={15} color="#64748b" />
          </View>

          {signing ? (
            <View className="gap-3">
              <NfcCardHero active={signing} stageNumber={currentStage} />

              <View className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 dark:border-blue-900 dark:bg-blue-950/40">
                <Text className="text-center font-poppins-medium text-xs text-blue-900 dark:text-blue-100">
                  {stage?.label ||
                    'Acerca tu DNIe a la parte posterior del teléfono y mantenlo quieto'}
                </Text>
              </View>

              <View className="gap-2 rounded-xl border border-border bg-background/60 p-3">
                {STEPS.map((step) => {
                  const done = currentStage > step.id;
                  const active = currentStage === step.id;
                  return (
                    <View
                      key={step.id}
                      className="flex-row items-center gap-2.5"
                    >
                      <View
                        className={`h-5 w-5 items-center justify-center rounded-full ${
                          done
                            ? 'bg-emerald-600'
                            : active
                              ? 'bg-primary'
                              : 'border border-border bg-card'
                        }`}
                      >
                        {done ? (
                          <Check size={12} color="#ffffff" />
                        ) : (
                          <Text
                            className={`font-poppins-semibold text-[10px] ${
                              active ? 'text-white' : 'text-muted-foreground'
                            }`}
                          >
                            {step.id}
                          </Text>
                        )}
                      </View>
                      <Text
                        className={`flex-1 font-poppins text-xs ${
                          done
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : active
                              ? 'font-poppins-semibold text-foreground'
                              : 'text-muted-foreground'
                        }`}
                      >
                        {step.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : (
            <View className="gap-3">
              {!hasSavedCan && (
                <NText
                  label="CAN del DNIe (6 dígitos, se guarda cifrado)"
                  value={canInput}
                  onChange={(t) =>
                    onChangeCan(t.replace(/[^\d]/g, '').slice(0, 6))
                  }
                  keyboardType="number-pad"
                  placeholder="Ej. 123456"
                />
              )}

              <NText
                label="PIN de firma digital (6 dígitos, nunca se guarda)"
                value={pinInput}
                onChange={(t) =>
                  onChangePin(t.replace(/[^\d]/g, '').slice(0, 6))
                }
                keyboardType="number-pad"
                secureTextEntry
                placeholder="••••••"
              />
            </View>
          )}

          <View className="mt-1 flex-row gap-2">
            <View className="flex-1">
              <NButton variant="outline" onPress={onCancel}>
                <NUiText>Cancelar</NUiText>
              </NButton>
            </View>
            {!signing && (
              <View className="flex-1">
                <NButton variant="primary" onPress={onStart}>
                  <NUiText>Iniciar lectura NFC</NUiText>
                </NButton>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
