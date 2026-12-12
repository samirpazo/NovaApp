import { Image } from 'expo-image';
import * as React from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import {
  getInstallationIsotype,
  getInstallationWordmark,
  installationBranding,
} from '@/lib/installationBranding';

interface BrandLockupProps {
  surface: 'light' | 'dark';
  height?: number;
}

export function BrandLockup({ surface, height = 34 }: BrandLockupProps) {
  const lockup = installationBranding.lockup;
  const isotypeSource = getInstallationIsotype(surface);
  const wordmarkSource = getInstallationWordmark(surface);

  if (!lockup || !wordmarkSource) {
    return (
      <View className="flex-row items-center gap-3">
        <Image
          source={isotypeSource}
          style={{ width: 32, height: 25 }}
          contentFit="contain"
          accessibilityLabel={installationBranding.name}
        />
        <Text
          className={`font-poppins-semibold text-2xl tracking-[-1px] ${
            surface === 'dark' ? 'text-[#f1f3f7]' : 'text-zinc-900'
          }`}
        >
          {installationBranding.name.toUpperCase()}
        </Text>
      </View>
    );
  }

  const scale = height / lockup.height;
  const width = Math.round(lockup.width * scale);

  return (
    <View
      style={{
        position: 'relative',
        width,
        height,
      }}
      accessibilityLabel={installationBranding.name}
    >
      <View
        style={{
          position: 'absolute',
          left: lockup.isotype.x * scale,
          top: lockup.isotype.y * scale,
          width: lockup.isotype.width * scale,
          height: lockup.isotype.height * scale,
        }}
      >
        <Image
          source={isotypeSource}
          style={{ width: '100%', height: '100%' }}
          contentFit="contain"
          accessibilityLabel={installationBranding.name}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          left: lockup.wordmark.x * scale,
          top: lockup.wordmark.y * scale,
          width: lockup.wordmark.width * scale,
          height: lockup.wordmark.height * scale,
        }}
      >
        <Image
          source={wordmarkSource}
          style={{ width: '100%', height: '100%' }}
          contentFit="contain"
          accessibilityLabel={installationBranding.name}
        />
      </View>
    </View>
  );
}
