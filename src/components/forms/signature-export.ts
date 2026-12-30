export const SIGNATURE_VIEWBOX_WIDTH = 720;
export const SIGNATURE_VIEWBOX_HEIGHT = 280;
export const SIGNATURE_MIN_DISTANCE = 1.8;
export const SIGNATURE_DEFAULT_COLOR = '#111827';
export const SIGNATURE_DEFAULT_STROKE_WIDTH = 3.4;

export interface SignaturePoint {
  x: number;
  y: number;
}

export interface SignatureStroke {
  points: SignaturePoint[];
  d: string;
  color: string;
  strokeWidth: number;
}

export function clampCoordinate(
  value: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Mapea una coordenada táctil local al espacio 1:1 del lienzo SVG actual,
 * garantizando que la tinta aparezca exactamente bajo la punta del dedo en cualquier
 * orientación o relación de aspecto sin bandas muertas.
 */
export function mapTouchToCanvas(
  localX: number,
  localY: number,
  canvasWidth: number,
  canvasHeight: number,
): SignaturePoint {
  const safeWidth =
    canvasWidth > 0 && Number.isFinite(canvasWidth)
      ? canvasWidth
      : SIGNATURE_VIEWBOX_WIDTH;
  const safeHeight =
    canvasHeight > 0 && Number.isFinite(canvasHeight)
      ? canvasHeight
      : SIGNATURE_VIEWBOX_HEIGHT;

  const x = clampCoordinate(localX, 0, safeWidth);
  const y = clampCoordinate(localY, 0, safeHeight);

  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

/**
 * Convierte una coordenada local del contenedor táctil al espacio lógico del viewBox (720x280),
 * protegiendo contra dimensiones 0/NaN y manteniendo los puntos dentro del lienzo.
 */
export function mapTouchToViewBox(
  localX: number,
  localY: number,
  layoutWidth: number,
  layoutHeight: number,
): SignaturePoint {
  const safeWidth =
    layoutWidth > 0 && Number.isFinite(layoutWidth) ? layoutWidth : 1;
  const safeHeight =
    layoutHeight > 0 && Number.isFinite(layoutHeight) ? layoutHeight : 1;

  const x = clampCoordinate(
    (localX / safeWidth) * SIGNATURE_VIEWBOX_WIDTH,
    0,
    SIGNATURE_VIEWBOX_WIDTH,
  );
  const y = clampCoordinate(
    (localY / safeHeight) * SIGNATURE_VIEWBOX_HEIGHT,
    0,
    SIGNATURE_VIEWBOX_HEIGHT,
  );

  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

export function shouldAcceptSignaturePoint(
  previous: SignaturePoint | undefined,
  next: SignaturePoint,
  minDistance = SIGNATURE_MIN_DISTANCE,
): boolean {
  if (!Number.isFinite(next.x) || !Number.isFinite(next.y)) {
    return false;
  }
  if (!previous) {
    return true;
  }
  return Math.hypot(next.x - previous.x, next.y - previous.y) >= minDistance;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/**
 * Construye un path SVG suave usando curvas Bézier cuadráticas entre puntos medios
 * (midpoint quadratic Bézier). Soporta tap único (punto visible), 2 puntos y trazos largos.
 */
export function buildSmoothSvgPath(points: readonly SignaturePoint[]): string {
  const len = points.length;
  if (len === 0) return '';

  const p0 = points[0];
  if (len === 1) {
    // Micro-segmento con strokeLinecap="round" renderiza un punto circular perfecto en iOS, Android y Web
    return `M ${fmt(p0.x)} ${fmt(p0.y)} L ${fmt(p0.x + 0.1)} ${fmt(p0.y)}`;
  }

  if (len === 2) {
    const p1 = points[1];
    return `M ${fmt(p0.x)} ${fmt(p0.y)} L ${fmt(p1.x)} ${fmt(p1.y)}`;
  }

  const firstMidX = (p0.x + points[1].x) * 0.5;
  const firstMidY = (p0.y + points[1].y) * 0.5;
  const commands: string[] = [
    `M ${fmt(p0.x)} ${fmt(p0.y)}`,
    `L ${fmt(firstMidX)} ${fmt(firstMidY)}`,
  ];

  for (let i = 1; i < len - 1; i += 1) {
    const ctrl = points[i];
    const next = points[i + 1];
    const midX = (ctrl.x + next.x) * 0.5;
    const midY = (ctrl.y + next.y) * 0.5;
    commands.push(`Q ${fmt(ctrl.x)} ${fmt(ctrl.y)} ${fmt(midX)} ${fmt(midY)}`);
  }

  const last = points[len - 1];
  commands.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  return commands.join(' ');
}

/**
 * Determina si un conjunto de trazos contiene al menos un trazo válido renderizable
 * (incluyendo puntos únicos/taps y curvas suavizadas).
 */
export function hasValidSignatureStrokes(
  strokes: readonly Pick<SignatureStroke, 'd' | 'points'>[],
): boolean {
  return strokes.some(
    (stroke) => stroke.points.length > 0 && stroke.d.trim().length > 0,
  );
}

/**
 * Calcula el viewBox recortado preservando la relación de aspecto de exportación (720x280)
 * con margen seguro para no cortar bordes ni trazos gruesos.
 */
export function signatureExportViewBox(
  paths: readonly string[],
  maxStrokeWidth = SIGNATURE_DEFAULT_STROKE_WIDTH,
): string {
  const points = paths.flatMap((path) => {
    const values = [...path.matchAll(/-?\d+(?:\.\d+)?/g)]
      .map(Number)
      .filter((value) => Number.isFinite(value));
    return Array.from(
      { length: Math.floor(values.length / 2) },
      (_, index) => ({
        x: values[index * 2],
        y: values[index * 2 + 1],
      }),
    );
  });
  if (!points.length) {
    return `0 0 ${SIGNATURE_VIEWBOX_WIDTH} ${SIGNATURE_VIEWBOX_HEIGHT}`;
  }

  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const pt of points) {
    if (pt.x < left) left = pt.x;
    if (pt.x > right) right = pt.x;
    if (pt.y < top) top = pt.y;
    if (pt.y > bottom) bottom = pt.y;
  }

  const safeStrokePad = Math.max(0, maxStrokeWidth) * 0.6;
  const span = Math.max(right - left, bottom - top);
  const padding = span * 0.12 + 8 + safeStrokePad;
  const aspectRatio = SIGNATURE_VIEWBOX_WIDTH / SIGNATURE_VIEWBOX_HEIGHT;

  let cropWidth = Math.max(24, right - left + padding * 2);
  let cropHeight = Math.max(24, bottom - top + padding * 2);
  if (cropWidth / cropHeight < aspectRatio) {
    cropWidth = cropHeight * aspectRatio;
  } else {
    cropHeight = cropWidth / aspectRatio;
  }

  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  return `${centerX - cropWidth / 2} ${centerY - cropHeight / 2} ${cropWidth} ${cropHeight}`;
}

/**
 * Normaliza la salida base64 devuelta por react-native-svg toDataURL
 * (algunas plataformas/versiones incluyen prefijo data: o saltos de línea).
 */
export function normalizeSignatureBase64(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
    .replace(/\s+/g, '');
  if (!cleaned) return null;
  return cleaned;
}

/**
 * Construye una representación SVG completa lista para rasterizar en Web (Canvas 2D)
 * sin necesidad de alterar el viewBox visible del componente.
 */
export function buildStandaloneSignatureSvg(
  strokes: readonly SignatureStroke[],
  viewBox: string,
  width = SIGNATURE_VIEWBOX_WIDTH,
  height = SIGNATURE_VIEWBOX_HEIGHT,
): string {
  const pathsMarkup = strokes
    .filter((s) => s.d.trim().length > 0)
    .map(
      (s) =>
        `<path d="${s.d}" fill="none" stroke="${s.color}" stroke-width="${s.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">${pathsMarkup}</svg>`;
}
