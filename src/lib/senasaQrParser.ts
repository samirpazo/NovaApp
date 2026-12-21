export interface SenasaQrValidation {
  isValid: boolean;
  expected: string;
  message: string;
}

export interface SenasaQrField {
  label: string;
  value: string;
  validation?: SenasaQrValidation;
}

export interface SenasaQrExpectedContext {
  plfCodSenasa?: string | null;
  enrollment?: string | null;
  quantity?: number | null;
}

export interface SenasaQrParseResult {
  fields: SenasaQrField[];
  isValid: boolean;
  errorMessage: string | null;
}

function normalizeString(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function extractNumber(str?: string | null): number | null {
  if (!str) return null;
  const cleaned = String(str).replace(/,/g, '');
  const match = cleaned.match(/\d+(\.\d+)?/);
  return match ? parseFloat(match[0]) : null;
}

function getSunatDocTypeName(type: string): string {
  if (type === '09') return 'Guía de Remisión Remitente';
  if (type === '31') return 'Guía de Remisión Transportista';
  if (type === '01') return 'Factura Electrónica';
  if (type === '03') return 'Boleta de Venta';
  return type;
}

function parseRawFields(rawContent: string): SenasaQrField[] {
  const content = rawContent.trim();
  if (!content) return [];

  // 0. Formato SENASA clave-valor (-Clave->Valor)
  if (content.includes('->')) {
    const regex = /-([^\r\n\-&=>]+)->/g;
    const keys: Array<{ name: string; index: number; length: number }> = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      keys.push({
        name: match[1].trim(),
        index: match.index,
        length: match[0].length,
      });
    }
    if (keys.length > 0) {
      return keys.map((currentKey, i) => {
        const valueStart = currentKey.index + currentKey.length;
        const valueEnd =
          i + 1 < keys.length ? keys[i + 1].index : content.length;
        const value = content.substring(valueStart, valueEnd).trim();
        return {
          label: currentKey.name,
          value: value || '-',
        };
      });
    }
  }

  // 1. Formato SUNAT separado por '|'
  if (content.includes('|')) {
    const parts = content.split('|');
    const labels = [
      'RUC Emisor',
      'Tipo Documento',
      'Serie',
      'Número Correlativo',
      'Impuesto / Valor',
      'Total',
      'Fecha Emisión',
      'Tipo Doc. Adquiriente',
      'Nro. Doc. Adquiriente',
      'Hash / Firma',
    ];
    return parts.map((part, index) => {
      const label = labels[index] || `Dato Adicional ${index + 1}`;
      let val = part.trim();
      if (index === 1) val = `${val} - ${getSunatDocTypeName(val)}`;
      return { label, value: val || '-' };
    });
  }

  // 2. URL con query params
  if (content.startsWith('http://') || content.startsWith('https://')) {
    try {
      const url = new URL(content);
      const rows: SenasaQrField[] = [
        { label: 'Enlace / URL', value: content },
        { label: 'Dominio', value: url.hostname },
      ];
      url.searchParams.forEach((value, key) => {
        rows.push({ label: key, value });
      });
      return rows;
    } catch {
      return [{ label: 'Contenido', value: content }];
    }
  }

  // 3. Líneas clave: valor o texto plano
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 1) {
    return lines.map((line, index) => {
      const sep = line.indexOf(':');
      if (sep > 0) {
        return {
          label: line.slice(0, sep).trim(),
          value: line.slice(sep + 1).trim() || '-',
        };
      }
      return { label: `Línea ${index + 1}`, value: line };
    });
  }

  return [{ label: 'Contenido', value: content }];
}

export function parseAndValidateSenasaQr(
  rawContent: string,
  expected: SenasaQrExpectedContext,
): SenasaQrParseResult {
  const baseFields = parseRawFields(rawContent);
  if (baseFields.length === 0) {
    return {
      fields: [],
      isValid: false,
      errorMessage: 'No se detectaron datos en el código QR.',
    };
  }

  const expectedSenasa = expected.plfCodSenasa?.trim() ?? '';
  const expectedSenasaNorm = normalizeString(expectedSenasa);
  const expectedPlate = expected.enrollment?.trim() ?? '';
  const expectedPlateNorm = normalizeString(expectedPlate);
  const expectedQty =
    expected.quantity != null ? Number(expected.quantity) : null;

  const validatedFields: SenasaQrField[] = baseFields.map((item) => {
    const labelNorm = normalizeString(item.label);
    const valNorm = normalizeString(item.value);
    let validation: SenasaQrValidation | undefined;

    // 1. LugarProd vs PlfCodSenasa
    if (labelNorm === 'lugarprod' || labelNorm === 'codsenasa') {
      if (expectedSenasaNorm) {
        const match = valNorm === expectedSenasaNorm;
        validation = {
          isValid: match,
          expected: expectedSenasa,
          message: match
            ? 'Coincide con Cod. SENASA'
            : `No coincide con Cod. SENASA (${expectedSenasa})`,
        };
      } else {
        validation = {
          isValid: false,
          expected: 'No asignado',
          message: 'El lote no tiene Código SENASA asignado',
        };
      }
    }
    // 2. Placa vs Enrollment
    else if (
      labelNorm === 'placa' ||
      labelNorm === 'vehplate' ||
      labelNorm === 'nroplaca'
    ) {
      if (expectedPlateNorm) {
        const match = valNorm === expectedPlateNorm;
        validation = {
          isValid: match,
          expected: expectedPlate,
          message: match
            ? 'Coincide con la placa del viaje'
            : `No coincide con la placa (${expectedPlate})`,
        };
      } else {
        validation = {
          isValid: false,
          expected: 'Sin placa',
          message: 'La recepción no tiene placa de vehículo registrada',
        };
      }
    }
    // 3. Jabas vs OagTviQuantity
    else if (
      labelNorm === 'jabas' ||
      labelNorm === 'cantidad' ||
      labelNorm === 'cantjabas' ||
      labelNorm === 'jabasreal' ||
      labelNorm === 'jabasreales'
    ) {
      const qrJabas = extractNumber(item.value);
      if (expectedQty != null && qrJabas != null) {
        const match = qrJabas === expectedQty;
        validation = {
          isValid: match,
          expected: String(expectedQty),
          message: match
            ? 'Coincide con las jabas recepcionadas'
            : `No coincide con las jabas recepcionadas (${expectedQty} und)`,
        };
      } else {
        validation = {
          isValid: false,
          expected: expectedQty != null ? String(expectedQty) : 'No definido',
          message: 'No se pudo validar la cantidad de jabas del QR',
        };
      }
    }

    return validation ? { ...item, validation } : item;
  });

  const validatedItems = validatedFields.filter((f) => f.validation);
  const hasFailure = validatedItems.some((f) => !f.validation?.isValid);

  if (hasFailure) {
    return {
      fields: validatedFields,
      isValid: false,
      errorMessage: 'El QR no cumple con los requisitos de los datos.',
    };
  }

  if (validatedItems.length === 0) {
    return {
      fields: validatedFields,
      isValid: false,
      errorMessage:
        'No se detectaron datos de validación SENASA (LugarProd, Placa, Jabas) en el código QR.',
    };
  }

  return {
    fields: validatedFields,
    isValid: true,
    errorMessage: null,
  };
}
