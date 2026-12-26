import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Shield,
  Smartphone,
} from 'lucide-react-native';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { z } from 'zod';

import { useAuthStore } from '@/auth';
import { FormNText } from '@/components/forms';
import { NButton } from '@/components/forms/NButton';
import { BrandLockup } from '@/components/layout/BrandLockup';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { InstallAppPrompt } from '@/components/InstallAppPrompt';
import { installationBranding } from '@/lib/installationBranding';

const loginSchema = z.object({
  User: z
    .string()
    .trim()
    .min(3, 'El usuario debe tener al menos 3 caracteres.'),
  Password: z
    .string()
    .min(4, 'La contraseña debe tener al menos 4 caracteres.'),
});

type LoginValues = z.infer<typeof loginSchema>;

function LoginBackground() {
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      width="100%"
      height="100%"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <Defs>
        <RadialGradient
          id="app-login-base"
          cx="50%"
          cy="18%"
          r="90%"
        >
          <Stop stopColor="#2f3640" />
          <Stop
            offset="48%"
            stopColor="#20252d"
          />
          <Stop
            offset="100%"
            stopColor="#14181e"
          />
        </RadialGradient>
        <RadialGradient
          id="app-login-brand-glow"
          cx="50%"
          cy="14%"
          r="58%"
        >
          <Stop
            stopColor={installationBranding.accentColor}
            stopOpacity={0.28}
          />
          <Stop
            offset="100%"
            stopColor={installationBranding.primaryColor}
            stopOpacity={0}
          />
        </RadialGradient>
      </Defs>
      <Rect
        width="100%"
        height="100%"
        fill="url(#app-login-base)"
      />
      <Rect
        width="100%"
        height="100%"
        fill="url(#app-login-brand-glow)"
      />
    </Svg>
  );
}

function LoginCardBackground() {
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      width="100%"
      height="100%"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient
          id="login-card-background"
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
        >
          <Stop
            stopColor="#f4f6f9"
            stopOpacity={0.96}
          />
          <Stop
            offset="100%"
            stopColor="#e3e8ef"
            stopOpacity={0.92}
          />
        </LinearGradient>
      </Defs>
      <Rect
        width="100%"
        height="100%"
        fill="url(#login-card-background)"
      />
    </Svg>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compact = width < 480;
  const { signIn, IsLoading, Error } = useAuthStore();
  const [showPassword, setShowPassword] = React.useState(false);
  const { control, handleSubmit } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { User: '', Password: '' },
  });

  const submit = handleSubmit(async ({ User, Password }) => {
    try {
      await signIn(User, Password);
      router.replace('/');
    } catch {
      // The authentication store renders the normalized error.
    }
  });

  return (
    <View style={styles.screen}>
      <LoginBackground />
      <SafeAreaView
        style={styles.safeArea}
        edges={['top', 'bottom', 'left', 'right']}
      >
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'android' ? 24 : 0}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets
          >
            <View style={styles.page}>
              <View style={styles.centerColumn}>
                <View style={styles.brandHeader}>
                  <BrandLockup
                    surface="dark"
                    height={compact ? 40 : 46}
                  />
                  <View style={styles.appBadge}>
                    <Smartphone
                      size={12}
                      color="#d4dce6"
                    />
                    <Text className="font-poppins-semibold text-[10px] uppercase tracking-[1.6px] text-[#d4dce6]">
                      App de campo · Modo offline
                    </Text>
                  </View>
                </View>

                <Card
                  className={`w-full overflow-hidden border border-white/[0.55] bg-transparent p-0 ${compact ? 'rounded-[20px]' : 'rounded-[22px]'}`}
                  style={styles.cardShadow}
                >
                  <LoginCardBackground />
                  <View
                    style={
                      compact
                        ? styles.mobileCardContent
                        : styles.desktopCardContent
                    }
                  >
                    <View style={styles.accent} />
                    <View style={styles.formHeader}>
                      <Text
                        className={`font-poppins-semibold tracking-[-0.8px] text-[#232830] ${compact ? 'text-[22px]' : 'text-[24px]'}`}
                        style={{ lineHeight: compact ? 28 : 31 }}
                      >
                        Bienvenido a {installationBranding.name}
                      </Text>
                      <Text className="mt-2 font-poppins text-xs leading-[1.65] text-[#4b5563]">
                        Ingresa con tu usuario para registrar y sincronizar tus
                        actividades en campo.
                      </Text>
                    </View>

                    <View className={compact ? 'gap-[16px]' : 'gap-[18px]'}>
                      <FormNText
                        control={control}
                        name="User"
                        label="Usuario"
                        labelClassName="font-poppins-semibold text-xs leading-[18px] text-[#2e333d]"
                        containerClassName="gap-[8px]"
                        placeholder="Tu usuario"
                        placeholderTextColor="#666e7b"
                        autoCapitalize="none"
                        autoCorrect={false}
                        clearable={false}
                        className={`${compact ? 'h-[50px] text-base' : 'h-[48px] text-sm'} rounded-[10px] border-[#b7bec9] bg-[#fafbfc] px-[14px] py-1 pr-[12px] text-[#2e333d] placeholder:text-[#666e7b] shadow-[inset_0_2px_4px_#252c3806]`}
                      />
                      <FormNText
                        control={control}
                        name="Password"
                        label="Contraseña"
                        labelClassName="font-poppins-semibold text-xs leading-[18px] text-[#2e333d]"
                        containerClassName="gap-[8px]"
                        placeholder="Tu contraseña"
                        placeholderTextColor="#666e7b"
                        secureTextEntry={!showPassword}
                        clearable={false}
                        className={`${compact ? 'h-[50px] text-base' : 'h-[48px] text-sm'} rounded-[10px] border-[#b7bec9] bg-[#fafbfc] px-[14px] py-1 pr-[52px] text-[#2e333d] placeholder:text-[#666e7b] shadow-[inset_0_2px_4px_#252c3806]`}
                        suffix={
                          <Pressable
                            accessibilityLabel={
                              showPassword
                                ? 'Ocultar contraseña'
                                : 'Mostrar contraseña'
                            }
                            accessibilityRole="button"
                            className="h-11 w-11 items-center justify-center rounded-lg"
                            style={{ transform: [{ translateX: -10 }] }}
                            onPress={() =>
                              setShowPassword((current) => !current)
                            }
                          >
                            {showPassword ? (
                              <EyeOff
                                size={20}
                                color="#667183"
                              />
                            ) : (
                              <Eye
                                size={20}
                                color="#667183"
                              />
                            )}
                          </Pressable>
                        }
                      />

                      {Error ? (
                        <View className="flex-row items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3">
                          <Shield
                            size={18}
                            className="mt-0.5 text-destructive"
                          />
                          <Text
                            className="min-w-0 flex-1 text-sm text-destructive"
                            role="alert"
                          >
                            {Error}
                          </Text>
                        </View>
                      ) : null}

                      <NButton
                        size="lg"
                        className={`mt-1 justify-between rounded-[10px] border px-[17px] ${compact ? 'h-[50px]' : 'h-[49px]'}`}
                        style={[
                          styles.submitShadow,
                          {
                            backgroundColor: installationBranding.primaryColor,
                            borderColor:
                              installationBranding.primaryBorderColor,
                          },
                        ]}
                        disabled={IsLoading}
                        onPress={submit}
                        accessibilityRole="button"
                      >
                        <Text className="font-poppins-semibold text-[13px] text-white">
                          {IsLoading ? 'Iniciando sesión…' : 'Iniciar sesión'}
                        </Text>
                        {!IsLoading ? (
                          <ArrowRight
                            size={19}
                            color="white"
                          />
                        ) : null}
                      </NButton>
                    </View>

                    <View style={styles.securityNote}>
                      <Shield
                        size={13}
                        color="#4b5563"
                      />
                      <Text className="font-poppins text-[10px] text-[#4b5563]">
                        Acceso seguro · Sincronización offline
                      </Text>
                    </View>
                  </View>
                </Card>

                <InstallAppPrompt />

                <View style={styles.footer}>
                  <Text className="font-poppins-semibold text-[10px] tracking-[0.5px] text-[#b5becb]">
                    NOVACORE DIGITAL S.A.C.S.
                  </Text>
                  <Text className="font-poppins text-[10px] tracking-[0.4px] text-[#8d97a6]">
                    RUC 20616769163 · © 2026
                  </Text>
                </View>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#14181e' },
  safeArea: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  page: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  centerColumn: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  brandHeader: {
    alignItems: 'center',
    gap: 14,
    marginBottom: 24,
  },
  appBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  desktopCardContent: {
    paddingHorizontal: 34,
    paddingTop: 34,
    paddingBottom: 28,
  },
  mobileCardContent: {
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 24,
  },
  cardShadow: {
    position: 'relative',
    boxShadow: '0px 16px 32px #090d1255, inset 0px 1px 0px #ffffff',
    elevation: 8,
  },
  submitShadow: { boxShadow: '0px 4px 10px #073e1e33' },
  accent: {
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: installationBranding.primaryColor,
    marginBottom: 22,
  },
  formHeader: { marginBottom: 24 },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 22,
  },
  footer: {
    marginTop: 22,
    alignItems: 'center',
    gap: 2,
  },
});
