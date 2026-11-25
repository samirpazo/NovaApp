/** Rechaza nombres JSON repetidos, incluso si usan escapes distintos. */
export function parseLicenseJson(text: string): unknown {
  if (!text || text.length > 65536)
    throw new Error('Documento de licencia demasiado grande.');
  const scopes: (Set<string> | null)[] = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '{' || char === '[') {
      if (scopes.length >= 32)
        throw new Error('Documento de licencia demasiado profundo.');
      scopes.push(char === '{' ? new Set<string>() : null);
    } else if (char === '}' || char === ']') scopes.pop();
    else if (char === '"') {
      const start = index;
      let closed = false;
      while (++index < text.length) {
        if (text[index] === '\\') index++;
        else if (text[index] === '"') {
          closed = true;
          break;
        }
      }
      if (!closed) throw new Error('Cadena JSON de licencia inválida.');
      let next = index + 1;
      while (/\s/.test(text[next] ?? '') && next < text.length) next++;
      if (text[next] === ':') {
        const key: unknown = JSON.parse(text.slice(start, index + 1));
        const scope = scopes[scopes.length - 1];
        if (typeof key !== 'string' || !scope || scope.has(key))
          throw new Error('Nombre JSON repetido o inválido en la licencia.');
        scope.add(key);
      }
    }
  }
  return JSON.parse(text);
}
