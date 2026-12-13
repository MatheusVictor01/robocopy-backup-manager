const INVALID_CHARS = /[<>"|\u0000-\u001f]/;
const DRIVE_ABSOLUTE = /^[A-Za-z]:[\\/]/;
const UNC_ABSOLUTE = /^\\\\(?!\.[\\/])[^\\/]+[\\/][^\\/]+/;

/** Inteiro sem sinal ("8" → 8). Qualquer outra coisa (vazio, "1e1", "-1", "2.5") → NaN. */
export function parseStrictInt(value) {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

/**
 * Valida um item de excludeDirs com as mesmas regras do backend (/XD):
 * um nome/curinga (node_modules, tmp*) ou um caminho absoluto (C:\Pasta, \\srv\share\pasta).
 * Retorna uma mensagem de erro ou '' se estiver ok.
 */
export function validateExcludeDir(raw, existing = []) {
  const value = String(raw ?? '').trim();

  if (!value) return 'Digite uma pasta ou padrão (ex.: node_modules).';
  if (INVALID_CHARS.test(value)) return 'Caracteres inválidos: < > " | e caracteres de controle não são permitidos.';
  if (/^[/-]/.test(value)) return 'O item não pode começar com "/" ou "-".';

  const rest = /^[A-Za-z]:/.test(value) ? value.slice(2) : value;
  if (rest.includes(':')) return 'O caractere ":" só é permitido na letra da unidade (C:\\...).';
  if (value.split(/[\\/]+/).includes('..')) return 'Segmentos ".." não são permitidos.';

  const looksLikePath = /[\\/]/.test(value) || /^[A-Za-z]:/.test(value);
  if (looksLikePath && !DRIVE_ABSOLUTE.test(value) && !UNC_ABSOLUTE.test(value)) {
    return 'Use um nome/padrão (node_modules, tmp*) ou um caminho absoluto (C:\\Pasta ou \\\\servidor\\share\\pasta).';
  }
  if (existing.some((d) => d.toLowerCase() === value.toLowerCase())) return 'Este item já está na lista.';
  return '';
}
