import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import { create } from 'zustand';

import { Text } from '@/components/ui/text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { resolveThemeMode, useAppearanceStore } from '@/theme/appearance';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  current: ToastItem | null;
  show: (tone: ToastTone, message: string, durationMs?: number) => void;
  dismiss: () => void;
}

let nextToastId = 1;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;

export const useToastStore = create<ToastState>((set) => ({
  current: null,
  show: (tone, message, durationMs) => {
    if (dismissTimer) clearTimeout(dismissTimer);
    const id = nextToastId++;
    set({ current: { id, tone, message } });
    const ms = durationMs ?? (tone === 'error' ? 4500 : 3000);
    dismissTimer = setTimeout(() => {
      set((state) => (state.current?.id === id ? { current: null } : state));
    }, ms);
  },
  dismiss: () => {
    if (dismissTimer) clearTimeout(dismissTimer);
    dismissTimer = null;
    set({ current: null });
  },
}));

export const toast = {
  success: (message: string, durationMs?: number) =>
    useToastStore.getState().show('success', message, durationMs),
  error: (message: string, durationMs?: number) =>
    useToastStore.getState().show('error', message, durationMs),
  info: (message: string, durationMs?: number) =>
    useToastStore.getState().show('info', message, durationMs),
  dismiss: () => useToastStore.getState().dismiss(),
};

export function NToastHost() {
  const current = useToastStore((state) => state.current);
  const dismiss = useToastStore((state) => state.dismiss);
  const preferences = useAppearanceStore((state) => state.preview);
  const systemColorScheme = useColorScheme();
  const themeMode = resolveThemeMode(preferences.Theme);
  const dark =
    themeMode === 'dark' ||
    (themeMode === 'system' && systemColorScheme === 'dark');

  if (!current) return null;

  const palette =
    current.tone === 'success'
      ? {
          bg: dark ? '#13261b' : '#ecfdf5',
          border: dark ? '#1f9c54' : '#10b981',
          iconColor: dark ? '#34d37a' : '#059669',
          text: dark ? '#ecfdf5' : '#064e3b',
          Icon: CheckCircle2,
        }
      : current.tone === 'error'
        ? {
            bg: dark ? '#2a1518' : '#fef2f2',
            border: dark ? '#ef4444' : '#dc2626',
            iconColor: dark ? '#f87171' : '#dc2626',
            text: dark ? '#fef2f2' : '#7f1d1d',
            Icon: AlertCircle,
          }
        : {
            bg: dark ? '#1a1d21' : '#ffffff',
            border: dark ? '#343b46' : '#cbd5e1',
            iconColor: dark ? '#93c5fd' : '#2563eb',
            text: dark ? '#f1f5f9' : '#0f172a',
            Icon: Info,
          };

  const Icon = palette.Icon;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: 62,
        left: 16,
        right: 16,
        alignItems: 'center',
        zIndex: 99999,
      }}
    >
      <Pressable
        accessibilityRole="alert"
        onPress={dismiss}
        style={{
          width: '100%',
          maxWidth: 420,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 12,
          borderWidth: 1,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          boxShadow: '0px 8px 24px rgba(0, 0, 0, 0.28)',
          elevation: 10,
        }}
      >
        <Icon
          size={18}
          color={palette.iconColor}
        />
        <Text
          className="flex-1 font-poppins-semibold text-xs leading-4"
          style={{ color: palette.text }}
        >
          {current.message}
        </Text>
        <X
          size={15}
          color={palette.text}
          style={{ opacity: 0.7 }}
        />
      </Pressable>
    </View>
  );
}
