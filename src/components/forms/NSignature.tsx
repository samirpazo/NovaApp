import { Check, Eraser, PenTool, Redo2, Undo2, X } from 'lucide-react-native';
import * as React from 'react';
import {
  Alert,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { NButton } from '@/components/forms/NButton';
import {
  buildSmoothSvgPath,
  buildStandaloneSignatureSvg,
  hasValidSignatureStrokes,
  mapTouchToCanvas,
  normalizeSignatureBase64,
  shouldAcceptSignaturePoint,
  SIGNATURE_DEFAULT_COLOR,
  SIGNATURE_VIEWBOX_HEIGHT,
  SIGNATURE_VIEWBOX_WIDTH,
  signatureExportViewBox,
  type SignaturePoint,
  type SignatureStroke,
} from '@/components/forms/signature-export';
import { Text } from '@/components/ui/text';
import type { PickedFile } from '@/lib/fileService';

const EXPORT_SCALE = 2;

const STROKE_PRESETS = [
  { id: 'fine', label: 'Trazo fino', width: 2.2, dotSize: 6 },
  { id: 'medium', label: 'Trazo medio', width: 3.4, dotSize: 8 },
  { id: 'bold', label: 'Trazo grueso', width: 5.2, dotSize: 11 },
] as const;

const INK_PRESETS = [
  { id: 'graphite', label: 'Tinta negra', color: '#111827' },
  { id: 'blue', label: 'Tinta azul', color: '#1d4ed8' },
] as const;

type StrokePresetId = (typeof STROKE_PRESETS)[number]['id'];

export interface NSignatureProps {
  onSave: (file: PickedFile) => Promise<void>;
  disabled?: boolean;
  hasSignature?: boolean;
  title?: string;
  description?: string;
  buttonLabel?: string;
  replaceButtonLabel?: string;
  fileName?: string;
  penColor?: string;
  showColorPicker?: boolean;
  showGuideLine?: boolean;
}

interface ActiveStrokeHandle {
  start: (d: string, color: string, strokeWidth: number) => void;
  updatePath: (d: string) => void;
  clear: () => void;
}

const CompletedStrokesLayer = React.memo(function CompletedStrokesLayer({
  strokes,
}: {
  strokes: readonly SignatureStroke[];
}) {
  return (
    <>
      {strokes.map((stroke, index) => (
        <Path
          key={index}
          d={stroke.d}
          fill="none"
          stroke={stroke.color}
          strokeWidth={stroke.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </>
  );
});

/**
 * Trazo activo aislado para evitar re-renderizar el Modal y los trazos previos
 * en cada evento táctil (60-120fps fluidos en Android/iOS/Web).
 */
const ActiveStrokePath = React.forwardRef<ActiveStrokeHandle>(
  function ActiveStrokePath(_props, ref) {
    const pathRef = React.useRef<Path>(null);
    const [active, setActive] = React.useState<{
      d: string;
      color: string;
      strokeWidth: number;
    } | null>(null);

    React.useImperativeHandle(
      ref,
      () => ({
        start: (d, color, strokeWidth) => {
          setActive({ d, color, strokeWidth });
        },
        updatePath: (d) => {
          if (
            Platform.OS !== 'web' &&
            pathRef.current &&
            typeof pathRef.current.setNativeProps === 'function'
          ) {
            pathRef.current.setNativeProps({ d });
            return;
          }
          setActive((prev) => (prev ? { ...prev, d } : prev));
        },
        clear: () => {
          setActive(null);
        },
      }),
      [],
    );

    if (!active) return null;

    return (
      <Path
        ref={pathRef}
        d={active.d}
        fill="none"
        stroke={active.color}
        strokeWidth={active.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  },
);

async function rasterizeSvgOnWeb(
  strokes: readonly SignatureStroke[],
  cropViewBox: string,
): Promise<string> {
  const width = SIGNATURE_VIEWBOX_WIDTH * EXPORT_SCALE;
  const height = SIGNATURE_VIEWBOX_HEIGHT * EXPORT_SCALE;
  const svgMarkup = buildStandaloneSignatureSvg(
    strokes,
    cropViewBox,
    width,
    height,
  );

  const svgBlob = new Blob([svgMarkup], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new globalThis.Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('No se pudo renderizar la firma en el navegador.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el lienzo de exportación.');
    }
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const base64 = normalizeSignatureBase64(dataUrl);
    if (!base64) {
      throw new Error('La firma no produjo una imagen válida.');
    }
    return base64;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function waitTwoAnimationFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

export function NSignature({
  onSave,
  disabled = false,
  hasSignature = false,
  title = 'Firma del productor',
  description = 'Firme dentro del recuadro con el dedo o lápiz.',
  buttonLabel = 'Firmar en pantalla',
  replaceButtonLabel = 'Reemplazar firma',
  fileName = 'firma-productor.png',
  penColor = SIGNATURE_DEFAULT_COLOR,
  showColorPicker = true,
  showGuideLine = true,
}: NSignatureProps) {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = React.useState(false);
  const [strokes, setStrokes] = React.useState<SignatureStroke[]>([]);
  const [redoStack, setRedoStack] = React.useState<SignatureStroke[]>([]);
  const [padSize, setPadSize] = React.useState({
    width: SIGNATURE_VIEWBOX_WIDTH,
    height: SIGNATURE_VIEWBOX_HEIGHT,
  });
  const [exportViewBoxOverride, setExportViewBoxOverride] = React.useState<
    string | null
  >(null);
  const [saving, setSaving] = React.useState(false);
  const [isDrawing, setIsDrawing] = React.useState(false);
  const [presetId, setPresetId] = React.useState<StrokePresetId>('medium');
  const [activeColor, setActiveColor] = React.useState<string>(penColor);

  React.useEffect(() => {
    setActiveColor(penColor);
  }, [penColor]);

  const activePreset = React.useMemo(
    () => STROKE_PRESETS.find((p) => p.id === presetId) ?? STROKE_PRESETS[1],
    [presetId],
  );

  const inkPresets = React.useMemo(() => {
    const normalized = penColor.trim().toLowerCase();
    const exists = INK_PRESETS.some(
      (ink) => ink.color.toLowerCase() === normalized,
    );
    if (exists || !normalized) return INK_PRESETS;
    return [
      { id: 'custom', label: 'Tinta personalizada', color: penColor },
      ...INK_PRESETS,
    ] as const;
  }, [penColor]);

  const svgRef = React.useRef<Svg>(null);
  const padRef = React.useRef<View>(null);
  const activePathRef = React.useRef<ActiveStrokeHandle>(null);

  // Refs estables para el PanResponder (evita cierres obsoletos y re-creaciones)
  const layoutRef = React.useRef({ width: 1, height: 1 });
  const windowOriginRef = React.useRef<{ x: number; y: number } | null>(null);
  const activePointsRef = React.useRef<SignaturePoint[]>([]);
  const activeTouchIdRef = React.useRef<string | null>(null);
  const activeStyleRef = React.useRef({
    color: activeColor,
    strokeWidth: activePreset.width,
  });
  const savingRef = React.useRef(false);

  React.useEffect(() => {
    activeStyleRef.current = {
      color: activeColor,
      strokeWidth: activePreset.width,
    };
  }, [activeColor, activePreset.width]);

  const measurePadOrigin = React.useCallback(() => {
    if (
      padRef.current &&
      typeof padRef.current.measureInWindow === 'function'
    ) {
      padRef.current.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          layoutRef.current = { width, height };
          windowOriginRef.current = { x, y };
        }
      });
    }
  }, []);

  const extractPoint = React.useCallback(
    (event: GestureResponderEvent): SignaturePoint | null => {
      const { nativeEvent } = event;
      const touches = nativeEvent.touches;

      // Si hay multi-touch activo, seguir solo el identificador del primer dedo
      let target = nativeEvent;
      if (touches && touches.length > 0 && activeTouchIdRef.current !== null) {
        const matched = touches.find(
          (touch) => String(touch.identifier) === activeTouchIdRef.current,
        );
        if (!matched) {
          return null;
        }
        target = matched;
      }

      const origin = windowOriginRef.current;
      const hasPageCoords =
        origin !== null &&
        typeof target.pageX === 'number' &&
        typeof target.pageY === 'number' &&
        Number.isFinite(target.pageX) &&
        Number.isFinite(target.pageY);

      const localX = hasPageCoords ? target.pageX - origin.x : target.locationX;
      const localY = hasPageCoords ? target.pageY - origin.y : target.locationY;

      return mapTouchToCanvas(
        localX,
        localY,
        layoutRef.current.width,
        layoutRef.current.height,
      );
    },
    [],
  );

  const finalizeActiveStroke = React.useCallback(() => {
    const pts = activePointsRef.current;
    activePointsRef.current = [];
    activeTouchIdRef.current = null;
    activePathRef.current?.clear();
    setIsDrawing(false);

    if (pts.length === 0) return;

    const d = buildSmoothSvgPath(pts);
    if (!d) return;

    const { color, strokeWidth } = activeStyleRef.current;
    const finalized: SignatureStroke = {
      points: pts,
      d,
      color,
      strokeWidth,
    };

    setStrokes((prev) => [...prev, finalized]);
    setRedoStack([]);
  }, []);

  const pan = React.useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => !savingRef.current,
      onMoveShouldSetPanResponderCapture: () => !savingRef.current,
      onStartShouldSetPanResponder: () => !savingRef.current,
      onMoveShouldSetPanResponder: () => !savingRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        if (savingRef.current) return;
        const touches = event.nativeEvent.touches;
        // Rechazar si entran 2+ dedos simultáneos (palma / pinch)
        if (touches && touches.length > 1) return;

        activeTouchIdRef.current =
          touches && touches.length === 1
            ? String(touches[0].identifier)
            : String(event.nativeEvent.identifier ?? '0');

        measurePadOrigin();
        const pt = extractPoint(event);
        if (!pt) return;

        activePointsRef.current = [pt];
        const d = buildSmoothSvgPath(activePointsRef.current);
        const { color, strokeWidth } = activeStyleRef.current;
        activePathRef.current?.start(d, color, strokeWidth);
        setIsDrawing(true);
      },
      onPanResponderMove: (event) => {
        if (savingRef.current || activePointsRef.current.length === 0) return;
        const touches = event.nativeEvent.touches;
        // Ignorar frames con más de un dedo para evitar saltos por palma
        if (touches && touches.length > 1) return;

        const pt = extractPoint(event);
        if (!pt) return;

        const last =
          activePointsRef.current[activePointsRef.current.length - 1];
        if (!shouldAcceptSignaturePoint(last, pt)) {
          return;
        }

        activePointsRef.current.push(pt);
        const d = buildSmoothSvgPath(activePointsRef.current);
        activePathRef.current?.updatePath(d);
      },
      onPanResponderRelease: () => {
        finalizeActiveStroke();
      },
      onPanResponderTerminate: () => {
        finalizeActiveStroke();
      },
    }),
  ).current;

  const hasStroke = hasValidSignatureStrokes(strokes);
  const showPlaceholder = !hasStroke && !isDrawing;

  const handleClose = React.useCallback(() => {
    if (savingRef.current) return;
    activePointsRef.current = [];
    activeTouchIdRef.current = null;
    activePathRef.current?.clear();
    setIsDrawing(false);
    setVisible(false);
  }, []);

  const handleUndo = React.useCallback(() => {
    if (savingRef.current) return;
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((redo) => [...redo, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = React.useCallback(() => {
    if (savingRef.current) return;
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setStrokes((curr) => [...curr, restored]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleClear = React.useCallback(() => {
    if (savingRef.current) return;
    activePointsRef.current = [];
    activeTouchIdRef.current = null;
    activePathRef.current?.clear();
    setIsDrawing(false);
    setStrokes([]);
    setRedoStack([]);
  }, []);

  const save = React.useCallback(async () => {
    if (!hasStroke || savingRef.current) return;

    savingRef.current = true;
    setSaving(true);

    const maxStrokeWidth = strokes.reduce<number>(
      (max, stroke) => Math.max(max, stroke.strokeWidth),
      activePreset.width,
    );
    const cropViewBox = signatureExportViewBox(
      strokes.map(({ d }) => d),
      maxStrokeWidth,
    );

    try {
      let base64: string | null = null;

      if (Platform.OS === 'web') {
        base64 = await rasterizeSvgOnWeb(strokes, cropViewBox);
      } else {
        setExportViewBoxOverride(cropViewBox);
        await waitTwoAnimationFrames();

        const rawData = await new Promise<string>((resolve, reject) => {
          if (!svgRef.current) {
            reject(new Error('No se pudo preparar la firma.'));
            return;
          }
          svgRef.current.toDataURL(
            (data) => {
              if (data) resolve(data);
              else reject(new Error('La firma no produjo una imagen válida.'));
            },
            {
              width: SIGNATURE_VIEWBOX_WIDTH * EXPORT_SCALE,
              height: SIGNATURE_VIEWBOX_HEIGHT * EXPORT_SCALE,
            },
          );
        });
        base64 = normalizeSignatureBase64(rawData);
      }

      if (!base64) {
        throw new Error('La firma no produjo una imagen válida.');
      }

      await onSave({
        uri: `data:image/png;base64,${base64}`,
        name: fileName,
        mimeType: 'image/png',
      });

      setVisible(false);
      setStrokes([]);
      setRedoStack([]);
    } catch (error) {
      Alert.alert(
        'No se pudo guardar la firma',
        error instanceof Error ? error.message : 'Inténtalo nuevamente.',
      );
    } finally {
      // Restaurar siempre el viewBox para evitar desfase si el guardado falló
      setExportViewBoxOverride(null);
      savingRef.current = false;
      setSaving(false);
    }
  }, [activePreset.width, fileName, hasStroke, onSave, strokes]);

  return (
    <>
      <NButton
        variant="outline"
        disabled={disabled}
        onPress={() => setVisible(true)}
      >
        <PenTool
          size={15}
          className="text-foreground"
        />
        <Text>{hasSignature ? replaceButtonLabel : buttonLabel}</Text>
      </NButton>

      <Modal
        visible={visible}
        animationType="slide"
        supportedOrientations={[
          'portrait',
          'landscape',
          'landscape-left',
          'landscape-right',
        ]}
        onRequestClose={handleClose}
      >
        <View
          className="flex-1 justify-center gap-3 bg-background px-5"
          style={{
            paddingTop: Math.max(insets.top, 20),
            paddingBottom: Math.max(insets.bottom, 20),
          }}
        >
          {/* Encabezado */}
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="text-lg font-poppins-semibold text-foreground">
                {title}
              </Text>
              <Text className="text-xs text-muted-foreground">
                {description}
              </Text>
            </View>
            <NButton
              variant="ghost"
              size="icon"
              disabled={saving}
              accessibilityLabel="Cerrar pantalla de firma"
              onPress={handleClose}
            >
              <X
                size={20}
                className="text-foreground"
              />
            </NButton>
          </View>

          {/* Contenedor del pad con barra de herramientas integrada */}
          <View className="overflow-hidden rounded-xl border border-border bg-card">
            {/* Barra de herramientas táctil: grosor, tinta, deshacer, rehacer, limpiar */}
            <View className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-2.5 py-2">
              <View className="flex-row items-center gap-2">
                {/* Presets de grosor */}
                <View className="flex-row items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
                  {STROKE_PRESETS.map((preset) => {
                    const selected = preset.id === presetId;
                    return (
                      <Pressable
                        key={preset.id}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={preset.label}
                        accessibilityState={{ selected, disabled: saving }}
                        onPress={() => setPresetId(preset.id)}
                        className={`h-8 w-8 items-center justify-center rounded-md ${
                          selected ? 'bg-primary/15' : ''
                        }`}
                      >
                        <View
                          style={{
                            width: preset.dotSize,
                            height: preset.dotSize,
                            borderRadius: preset.dotSize / 2,
                            backgroundColor: selected ? activeColor : '#6b7280',
                          }}
                        />
                      </Pressable>
                    );
                  })}
                </View>

                {/* Selector de color de tinta */}
                {showColorPicker ? (
                  <View className="flex-row items-center gap-1 rounded-lg border border-border bg-background p-0.5">
                    {inkPresets.map((ink) => {
                      const selected =
                        activeColor.toLowerCase() === ink.color.toLowerCase();
                      return (
                        <Pressable
                          key={ink.id}
                          disabled={saving}
                          accessibilityRole="button"
                          accessibilityLabel={ink.label}
                          accessibilityState={{ selected, disabled: saving }}
                          onPress={() => setActiveColor(ink.color)}
                          className={`h-8 w-8 items-center justify-center rounded-md ${
                            selected ? 'bg-primary/15' : ''
                          }`}
                        >
                          <View
                            style={{
                              width: 14,
                              height: 14,
                              borderRadius: 7,
                              backgroundColor: ink.color,
                              borderWidth: selected ? 2 : 1,
                              borderColor: selected ? '#2563eb' : '#d1d5db',
                            }}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              {/* Deshacer / Rehacer / Limpiar */}
              <View className="flex-row items-center gap-1">
                <NButton
                  variant="ghost"
                  size="icon"
                  disabled={!strokes.length || saving}
                  accessibilityLabel="Deshacer último trazo"
                  onPress={handleUndo}
                >
                  <Undo2
                    size={16}
                    className="text-foreground"
                  />
                </NButton>
                <NButton
                  variant="ghost"
                  size="icon"
                  disabled={!redoStack.length || saving}
                  accessibilityLabel="Rehacer trazo"
                  onPress={handleRedo}
                >
                  <Redo2
                    size={16}
                    className="text-foreground"
                  />
                </NButton>
                <NButton
                  variant="ghost"
                  size="icon"
                  disabled={!strokes.length || saving}
                  accessibilityLabel="Limpiar firma"
                  onPress={handleClear}
                >
                  <Eraser
                    size={16}
                    className="text-destructive"
                  />
                </NButton>
              </View>
            </View>

            {/* Superficie blanca de firma */}
            <View
              ref={padRef}
              className="relative h-60 w-full overflow-hidden bg-white"
              accessibilityLabel={`Área de firma: ${title}`}
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                if (width > 0 && height > 0) {
                  layoutRef.current = { width, height };
                  setPadSize((prev) =>
                    Math.abs(prev.width - width) < 0.5 &&
                    Math.abs(prev.height - height) < 0.5
                      ? prev
                      : { width, height },
                  );
                }
                measurePadOrigin();
              }}
              {...pan.panHandlers}
            >
              {/* Línea guía visual (fuera del Svg, no se exporta en el PNG) */}
              {showGuideLine ? (
                <View
                  pointerEvents="none"
                  className="absolute inset-x-5 bottom-[24%] flex-row items-end gap-2"
                >
                  <Text className="text-xs leading-none text-black/25">×</Text>
                  <View className="flex-1 border-b border-dashed border-black/15" />
                </View>
              ) : null}

              {/* Placeholder discreto */}
              {showPlaceholder ? (
                <View
                  pointerEvents="none"
                  className="absolute inset-0 items-center justify-center"
                >
                  <Text className="text-sm font-poppins-medium text-black/30">
                    Firme aquí
                  </Text>
                </View>
              ) : null}

              <View
                pointerEvents="none"
                className="h-full w-full"
              >
                <Svg
                  ref={svgRef}
                  width="100%"
                  height="100%"
                  viewBox={
                    exportViewBoxOverride ??
                    `0 0 ${padSize.width} ${padSize.height}`
                  }
                >
                  <CompletedStrokesLayer strokes={strokes} />
                  <ActiveStrokePath ref={activePathRef} />
                </Svg>
              </View>
            </View>
          </View>

          {/* Pie con acciones principales */}
          <View className="flex-row justify-between gap-3 pt-1">
            <NButton
              variant="outline"
              disabled={saving}
              onPress={handleClose}
            >
              <Text>Cancelar</Text>
            </NButton>
            <NButton
              disabled={!hasStroke || saving}
              isLoading={saving}
              onPress={() => void save()}
            >
              {!saving ? (
                <Check
                  size={16}
                  className="text-primary-foreground"
                />
              ) : null}
              <Text>{saving ? 'Guardando…' : 'Usar firma'}</Text>
            </NButton>
          </View>
        </View>
      </Modal>
    </>
  );
}
