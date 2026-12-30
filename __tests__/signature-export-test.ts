import {
  buildSmoothSvgPath,
  buildStandaloneSignatureSvg,
  clampCoordinate,
  hasValidSignatureStrokes,
  mapTouchToCanvas,
  mapTouchToViewBox,
  normalizeSignatureBase64,
  shouldAcceptSignaturePoint,
  signatureExportViewBox,
  type SignatureStroke,
} from '@/components/forms/signature-export';

describe('signature-export engine', () => {
  test('exports the signature crop around the strokes with the image aspect ratio', () => {
    const [x, y, width, height] = signatureExportViewBox([
      'M 300 100 L 360 120 L 400 180',
    ])
      .split(' ')
      .map(Number);

    expect(x).toBeLessThan(300);
    expect(y).toBeLessThan(100);
    expect(x + width).toBeGreaterThan(400);
    expect(y + height).toBeGreaterThan(180);
    expect(width / height).toBeCloseTo(720 / 280);
  });

  test('keeps the full signature canvas when there are no strokes', () => {
    expect(signatureExportViewBox([])).toBe('0 0 720 280');
  });

  test('handles single-point taps, 2-point segments and smooth quadratic Bezier curves', () => {
    expect(buildSmoothSvgPath([])).toBe('');

    const dot = buildSmoothSvgPath([{ x: 100, y: 80 }]);
    expect(dot).toBe('M 100 80 L 100.1 80');

    const line = buildSmoothSvgPath([
      { x: 10, y: 20 },
      { x: 50, y: 60 },
    ]);
    expect(line).toBe('M 10 20 L 50 60');

    const curve = buildSmoothSvgPath([
      { x: 10, y: 20 },
      { x: 40, y: 80 },
      { x: 90, y: 30 },
      { x: 140, y: 70 },
    ]);
    expect(curve).toContain('M 10 20');
    expect(curve).toContain('Q 40 80');
    expect(curve).toContain('Q 90 30');
    expect(curve.endsWith('L 140 70')).toBe(true);

    // El recorte también funciona correctamente sobre paths con curvas Q
    const [cx, cy, cw, ch] = signatureExportViewBox([curve], 5.2)
      .split(' ')
      .map(Number);
    expect(cx).toBeLessThan(10);
    expect(cy).toBeLessThan(20);
    expect(cx + cw).toBeGreaterThan(140);
    expect(cy + ch).toBeGreaterThan(80);
    expect(cw / ch).toBeCloseTo(720 / 280);
  });

  test('clamps and maps touch coordinates safely in 1:1 canvas and legacy viewBox modes', () => {
    expect(clampCoordinate(Number.NaN, 0, 100)).toBe(0);
    expect(clampCoordinate(-20, 0, 100)).toBe(0);
    expect(clampCoordinate(250, 0, 100)).toBe(100);

    expect(mapTouchToCanvas(120.44, 65.88, 340, 240)).toEqual({
      x: 120.4,
      y: 65.9,
    });
    expect(mapTouchToCanvas(-15, 999, 340, 240)).toEqual({
      x: 0,
      y: 240,
    });
    expect(mapTouchToCanvas(50, 50, 0, 0)).toEqual({
      x: 50,
      y: 50,
    });

    expect(mapTouchToViewBox(180, 70, 360, 140)).toEqual({
      x: 360,
      y: 140,
    });
  });

  test('filters micro-jitter and non-finite coordinates', () => {
    const p0 = { x: 40, y: 40 };
    expect(shouldAcceptSignaturePoint(undefined, p0)).toBe(true);
    expect(shouldAcceptSignaturePoint(p0, { x: 40.5, y: 40.5 })).toBe(false);
    expect(shouldAcceptSignaturePoint(p0, { x: 43, y: 40 })).toBe(true);
    expect(shouldAcceptSignaturePoint(p0, { x: Number.NaN, y: 40 })).toBe(
      false,
    );
  });

  test('detects valid strokes including single-point taps', () => {
    expect(hasValidSignatureStrokes([])).toBe(false);
    expect(hasValidSignatureStrokes([{ points: [], d: '' }])).toBe(false);
    expect(
      hasValidSignatureStrokes([
        { points: [{ x: 10, y: 10 }], d: 'M 10 10 L 10.1 10' },
      ]),
    ).toBe(true);
  });

  test('normalizes base64 output with or without data URI prefix and whitespace', () => {
    expect(
      normalizeSignatureBase64('data:image/png;base64, iVBORw0KGgo=\n'),
    ).toBe('iVBORw0KGgo=');
    expect(normalizeSignatureBase64('  abc123  ')).toBe('abc123');
    expect(normalizeSignatureBase64('   ')).toBeNull();
  });

  test('builds standalone SVG markup preserving stroke colors and widths', () => {
    const strokes: SignatureStroke[] = [
      {
        points: [
          { x: 10, y: 20 },
          { x: 80, y: 60 },
        ],
        d: 'M 10 20 L 80 60',
        color: '#1d4ed8',
        strokeWidth: 3.4,
      },
    ];
    const svg = buildStandaloneSignatureSvg(strokes, '0 0 200 100', 1440, 560);
    expect(svg).toContain('width="1440"');
    expect(svg).toContain('height="560"');
    expect(svg).toContain('viewBox="0 0 200 100"');
    expect(svg).toContain('stroke="#1d4ed8"');
    expect(svg).toContain('stroke-width="3.4"');
  });
});
