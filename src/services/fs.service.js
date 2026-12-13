'use strict';

const fs = require('fs/promises');
const path = require('path');

const IS_WIN = process.platform === 'win32';

const MAX_PATH_LENGTH = 32767;
const STAT_CONCURRENCY = 64;
const MAX_REPORTED_ERRORS = 20;
const BYTES_PER_GB = 1024 ** 3;

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Parâmetros da estimativa de tempo (ajustáveis por variável de ambiente)
const THROUGHPUT_MB_S = positiveNumber(process.env.ESTIMATE_THROUGHPUT_MB_S, 100);
const PER_FILE_MS = positiveNumber(process.env.ESTIMATE_PER_FILE_MS, 5);

// Caracteres proibidos em caminhos do Windows (+ caracteres de controle)
const INVALID_PATH_CHARS = /[<>"|?*\u0000-\u001f]/;
// Em excludeDirs os curingas * e ? são permitidos (/XD aceita curingas)
const INVALID_EXCLUDE_CHARS = /[<>"|\u0000-\u001f]/;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

class PathValidationError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PathValidationError';
    this.status = 400;
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Validação                                                           */
/* ------------------------------------------------------------------ */

/** No Windows exige letra de unidade (C:\...) ou UNC (\\servidor\share). */
function isAbsoluteSafe(p) {
  if (IS_WIN) {
    return /^[A-Za-z]:[\\/]/.test(p) || /^\\\\(?!\.[\\/])[^\\/]+[\\/][^\\/]+/.test(p);
  }
  return path.isAbsolute(p);
}

/** ':' só é aceito na letra da unidade (bloqueia também streams NTFS, ex.: arq:stream). */
function hasStrayColon(p) {
  const rest = /^[A-Za-z]:/.test(p) ? p.slice(2) : p;
  return rest.includes(':');
}

function hasTraversal(p) {
  return p.split(/[\\/]+/).includes('..');
}

function assertSafePath(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PathValidationError(`"${label}" é obrigatório.`, 'PATH_REQUIRED');
  }
  const raw = value.trim();

  if (raw.length > MAX_PATH_LENGTH) {
    throw new PathValidationError(`"${label}" excede o tamanho máximo permitido.`, 'PATH_TOO_LONG');
  }
  if (INVALID_PATH_CHARS.test(raw) || hasStrayColon(raw)) {
    throw new PathValidationError(
      `"${label}" contém caracteres inválidos (< > " | ? * : fora da unidade, ou caracteres de controle).`,
      'PATH_INVALID_CHARS'
    );
  }
  if (!isAbsoluteSafe(raw)) {
    throw new PathValidationError(
      `"${label}" deve ser um caminho absoluto (ex.: C:\\Dados ou \\\\servidor\\share).`,
      'PATH_NOT_ABSOLUTE'
    );
  }
  if (hasTraversal(raw)) {
    throw new PathValidationError(`"${label}" não pode conter segmentos "..".`, 'PATH_TRAVERSAL');
  }
  if (IS_WIN && raw.split(/[\\/]+/).some((s) => RESERVED_NAMES.test(s))) {
    throw new PathValidationError(`"${label}" contém um nome reservado do Windows (CON, NUL, COM1...).`, 'PATH_RESERVED_NAME');
  }

  // Normaliza: resolve "." e remove barra final (exceto na raiz)
  return path.resolve(raw);
}

/** excludeDirs aceita nome/curinga (ex.: node_modules, tmp*) ou caminho absoluto. */
function assertSafeExclude(entry) {
  if (typeof entry !== 'string' || !entry.trim()) {
    throw new PathValidationError('"excludeDirs" não pode conter itens vazios.', 'EXCLUDE_INVALID');
  }
  const raw = entry.trim();

  if (INVALID_EXCLUDE_CHARS.test(raw) || hasStrayColon(raw) || hasTraversal(raw)) {
    throw new PathValidationError(`Item inválido em "excludeDirs": "${raw}".`, 'EXCLUDE_INVALID');
  }
  // Evita que o item seja interpretado como chave (switch) pelo Robocopy
  if (IS_WIN && /^[/-]/.test(raw)) {
    throw new PathValidationError(`Item inválido em "excludeDirs": "${raw}".`, 'EXCLUDE_INVALID');
  }

  const looksLikePath = /[\\/]/.test(raw) || /^[A-Za-z]:/.test(raw);
  if (looksLikePath) {
    if (!isAbsoluteSafe(raw)) {
      throw new PathValidationError(
        `Item de "excludeDirs" deve ser um nome (ex.: node_modules) ou um caminho absoluto: "${raw}".`,
        'EXCLUDE_INVALID'
      );
    }
    return path.resolve(raw);
  }
  return raw;
}

function samePath(a, b) {
  return IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function statOrNull(p) {
  try {
    return await fs.stat(p);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw new PathValidationError(`Não foi possível acessar "${p}" (${err.code}).`, 'PATH_ACCESS_ERROR');
  }
}

/**
 * Valida source/destination/excludeDirs e devolve os valores normalizados.
 * Lança PathValidationError (status 400) em caso de problema.
 */
async function validatePaths(source, destination, excludeDirs = []) {
  const src = assertSafePath(source, 'source');
  const dst = assertSafePath(destination, 'destination');
  const xd = [...new Set(excludeDirs.map(assertSafeExclude))];

  if (samePath(src, dst)) {
    throw new PathValidationError('"source" e "destination" não podem ser iguais.', 'SAME_PATH');
  }

  const srcStat = await statOrNull(src);
  if (!srcStat) {
    throw new PathValidationError(`"source" não existe: ${src}`, 'SOURCE_NOT_FOUND');
  }
  if (!srcStat.isDirectory()) {
    throw new PathValidationError(`"source" não é um diretório: ${src}`, 'SOURCE_NOT_DIRECTORY');
  }

  const dstStat = await statOrNull(dst);
  if (dstStat && !dstStat.isDirectory()) {
    throw new PathValidationError(`"destination" existe e não é um diretório: ${dst}`, 'DESTINATION_NOT_DIRECTORY');
  }

  // Compara também os caminhos reais (links simbólicos/junctions)
  const srcReal = await fs.realpath(src);
  const dstReal = dstStat ? await fs.realpath(dst) : dst;

  if (samePath(srcReal, dstReal)) {
    throw new PathValidationError('"source" e "destination" apontam para o mesmo local.', 'SAME_PATH');
  }
  if (isInside(dstReal, srcReal)) {
    throw new PathValidationError('"destination" não pode estar dentro de "source".', 'DESTINATION_INSIDE_SOURCE');
  }
  if (isInside(srcReal, dstReal)) {
    throw new PathValidationError('"source" não pode estar dentro de "destination".', 'SOURCE_INSIDE_DESTINATION');
  }

  return { source: src, destination: dst, excludeDirs: xd };
}

/* ------------------------------------------------------------------ */
/* Varredura                                                           */
/* ------------------------------------------------------------------ */

function wildcardToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const body = escaped.replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${body}$`, IS_WIN ? 'i' : '');
}

/** Mesma semântica do /XD: nome (em qualquer nível) ou caminho completo, com curingas. */
function buildExcludeMatcher(excludeDirs = []) {
  const names = [];
  const paths = [];
  for (const entry of excludeDirs) {
    (path.isAbsolute(entry) ? paths : names).push(wildcardToRegExp(entry));
  }
  return (fullPath, name) => names.some((r) => r.test(name)) || paths.some((r) => r.test(fullPath));
}

function estimateSeconds(totalBytes, totalFiles, threads = 8) {
  const transfer = totalBytes / (THROUGHPUT_MB_S * 1024 * 1024);
  const overhead = (totalFiles * PER_FILE_MS) / 1000 / Math.max(1, threads);
  return Math.ceil(transfer + overhead);
}

/**
 * Percorre `source` recursivamente (sem seguir links/junctions e ignorando excludeDirs)
 * e devolve totais de arquivos, bytes/GB e uma estimativa de tempo em segundos.
 */
async function scanDirectory(source, { excludeDirs = [], threads = 8 } = {}) {
  const isExcluded = buildExcludeMatcher(excludeDirs);

  let totalFiles = 0;
  let totalDirs = 0;
  let totalBytes = 0;
  let excludedDirsCount = 0;
  let symlinks = 0;
  let unreadable = 0;
  const unreadablePaths = [];

  const noteUnreadable = (p) => {
    unreadable += 1;
    if (unreadablePaths.length < MAX_REPORTED_ERRORS) unreadablePaths.push(p);
  };

  const stack = [source];
  while (stack.length) {
    const dir = stack.pop();

    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      noteUnreadable(dir);
      continue;
    }

    const files = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        symlinks += 1;
      } else if (entry.isDirectory()) {
        if (isExcluded(full, entry.name)) {
          excludedDirsCount += 1;
        } else {
          totalDirs += 1;
          stack.push(full);
        }
      } else if (entry.isFile()) {
        files.push(full);
      }
    }

    for (let i = 0; i < files.length; i += STAT_CONCURRENCY) {
      const chunk = files.slice(i, i + STAT_CONCURRENCY);
      const results = await Promise.allSettled(chunk.map((f) => fs.lstat(f)));
      results.forEach((r, idx) => {
        if (r.status === 'fulfilled') {
          totalFiles += 1;
          totalBytes += r.value.size;
        } else {
          noteUnreadable(chunk[idx]);
        }
      });
    }
  }

  return {
    totalFiles,
    totalDirs,
    totalBytes,
    totalSizeGB: Math.round((totalBytes / BYTES_PER_GB) * 1000) / 1000,
    estimatedSeconds: estimateSeconds(totalBytes, totalFiles, threads),
    skipped: { excludedDirs: excludedDirsCount, symlinks, unreadable, unreadablePaths },
  };
}

module.exports = {
  PathValidationError,
  assertSafePath,
  assertSafeExclude,
  validatePaths,
  scanDirectory,
  estimateSeconds,
};
