import jsQR from 'jsqr';
import { Platform } from 'react-native';

import type { PickedFile } from '@/lib/fileService';

export async function decodeQrFromPickedImage(
  picked: PickedFile,
): Promise<string> {
  if (Platform.OS !== 'web') {
    throw new Error(
      'La lectura automática de imagen QR solo está disponible en web por ahora. Use el navegador móvil o Nova Web.',
    );
  }

  const imageUrl = picked.file ? URL.createObjectURL(picked.file) : picked.uri;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('No se pudo cargar la imagen seleccionada.'));
      el.src = imageUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('No se pudo inicializar el lector de imagen QR.');
    }

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const decoded = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });

    if (!decoded?.data?.trim()) {
      throw new Error(
        'No se detectó un código QR legible en la imagen seleccionada.',
      );
    }

    return decoded.data.trim();
  } finally {
    if (picked.file) {
      URL.revokeObjectURL(imageUrl);
    }
  }
}
