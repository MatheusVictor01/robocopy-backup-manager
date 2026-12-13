'use strict';

const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { StringDecoder } = require('string_decoder');

const IS_WIN = process.platform === 'win32';

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/* ------------------------------------------------------------------ */
/* Configuração                                                        */
/* ------------------------------------------------------------------ */

// Simulação (dry-run)
const MAX_LOG_LINES = 5000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const SIMULATE_TIMEOUT_MS = positiveNumber(process.env.SIMULATE_TIMEOUT_MS, 5 * 60 * 1000);

// Jobs
const JOB_LOG_MAX_LINES = positiveNumber(process.env.JOB_LOG_MAX_LINES, 5000); // por stream
const JOB_TTL_MS = positiveNumber(process.env.JOB_TTL_MS, 24 * 60 * 60 * 1000); // retenção dos jobs finalizados
const MAX_JOBS = positiveNumber(process.env.MAX_JOBS, 200);
const STOP_TIMEOUT_MS = positiveNumber(process.env.STOP_TIMEOUT_MS, 5000); // espera pelo encerramento do processo
const DEFAULT_HISTORY_LIMIT = 50;
const MAX_HISTORY_LIMIT = 200;
const MAX_PENDING_CHARS = 64 * 1024; // linha parcial máxima antes de forçar a emissão
const DEFAULT_TAIL = 50;
const MAX_TAIL = 1000;

// Página de código OEM do console do Windows (pt-BR = cp850). Alternativas: latin1, utf8.
const OUTPUT_ENCODING = (process.env.ROBOCOPY_OUTPUT_ENCODING || 'cp850').toLowerCase();

// Bytes 0x80–0xFF do cp850
const CP850_HIGH =
  'ÇüéâäàåçêëèïîìÄÅ' +
  'ÉæÆôöòûùÿÖÜø£Ø×ƒ' +
  'áíóúñÑªº¿®¬½¼¡«»' +
  '░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐' +
  '└┴┬├─┼ãÃ╚╔╩╦╠═╬¤' +
  'ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀' +
  'ÓßÔÒõÕµþÞÚÛÙýÝ¯´' +
  '\u00AD±‗¾¶§÷¸°¨·¹³²■\u00A0';

class RobocopyError extends Error {
  constructor(message, { code = 'ROBOCOPY_ERROR', status = 500, details } = {}) {
    super(message);
    this.name = 'RobocopyError';
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

/* ------------------------------------------------------------------ */
/* Montagem do comando                                                 */
/* ------------------------------------------------------------------ */

function asInt(value, name) {
  if (!Number.isInteger(value)) {
    throw new RobocopyError(`Opção "${name}" inválida.`, { code: 'INVALID_OPTION', status: 400 });
  }
  return value;
}

/**
 * Monta o array de argumentos (sem shell). Os caminhos já devem ter sido
 * validados/normalizados pelo fs.service.
 * `/MIR` somente quando options.mirror === true; `/L` somente em dry-run.
 */
function buildArgs({ source, destination, options }, { dryRun = false } = {}) {
  const args = [source, destination];

  args.push(options.mirror === true ? '/MIR' : '/E');
  if (options.restartable) args.push('/Z');
  args.push(
    `/MT:${asInt(options.threads, 'threads')}`,
    `/R:${asInt(options.retries, 'retries')}`,
    `/W:${asInt(options.waitSeconds, 'waitSeconds')}`
  );
  if (dryRun) args.push('/L'); // dry-run: lista sem copiar/excluir nada
  args.push('/NP', '/BYTES'); // sem % de progresso; tamanhos em bytes

  // /XD deve ser o último: consome todos os itens seguintes como diretórios
  if (options.excludeDirs && options.excludeDirs.length) {
    args.push('/XD', ...options.excludeDirs);
  }
  return args;
}

/** Texto de exibição (não é usado para executar). */
function formatCommandPreview(args) {
  const xdIndex = args.indexOf('/XD');
  const parts = args.map((arg, i) => (i < 2 || (xdIndex !== -1 && i > xdIndex) ? `"${arg}"` : arg));
  return ['robocopy', ...parts].join(' ');
}

/* ------------------------------------------------------------------ */
/* Saída do processo                                                   */
/* ------------------------------------------------------------------ */

/** Cria um decodificador com estado (seguro para chunks que cortam caracteres multibyte). */
function createDecoder() {
  if (OUTPUT_ENCODING === 'cp850') {
    return (buffer) => {
      let out = '';
      for (const b of buffer) out += b < 0x80 ? String.fromCharCode(b) : CP850_HIGH[b - 0x80];
      return out;
    };
  }
  const decoder = new StringDecoder(OUTPUT_ENCODING === 'latin1' ? 'latin1' : 'utf8');
  return (buffer) => decoder.write(buffer);
}

function mapSpawnError(err) {
  if (err.code === 'ENOENT') {
    return { code: 'ROBOCOPY_NOT_FOUND', message: 'Robocopy não encontrado no PATH (disponível apenas no Windows).' };
  }
  return { code: 'ROBOCOPY_SPAWN_FAILED', message: `Falha ao iniciar o Robocopy: ${err.message}` };
}

/* ------------------------------------------------------------------ */
/* Exit codes oficiais do Robocopy                                     */
/* ------------------------------------------------------------------ */

// Bits do exit code (documentação da Microsoft)
const EXIT_FLAGS = [
  [1, 'Um ou mais arquivos foram copiados com sucesso.'],
  [2, 'Existem arquivos ou diretórios extras no destino (ausentes na origem).'],
  [4, 'Foram detectados arquivos ou diretórios incompatíveis (mismatched).'],
  [8, 'Alguns arquivos ou diretórios não puderam ser copiados (falhas após esgotar as tentativas).'],
  [16, 'Erro grave: nada foi copiado (ex.: parâmetros inválidos ou sem acesso à origem/destino).'],
];

/**
 * Traduz o exit code:
 *   0     → no_changes
 *   1–3   → completed
 *   4–7   → completed_with_warnings
 *   >= 8  → failed
 */
function translateExitCode(code) {
  if (!Number.isInteger(code) || code < 0) {
    return { code: null, status: 'failed', message: 'O processo terminou sem um exit code válido.', flags: [] };
  }

  let status;
  let message;
  if (code === 0) {
    status = 'no_changes';
    message = 'Sucesso sem alterações: origem e destino já estavam sincronizados.';
  } else if (code <= 3) {
    status = 'completed';
    message = 'Sucesso: cópia/sincronização concluída.';
  } else if (code <= 7) {
    status = 'completed_with_warnings';
    message = 'Concluído com alertas: há divergências ou itens ignorados. Revise o log.';
  } else {
    status = 'failed';
    message = 'Erro crítico: o backup não foi concluído com sucesso. Revise o log.';
  }

  const flags = EXIT_FLAGS.filter(([bit]) => code & bit).map(([, text]) => text);
  return { code, status, message, flags };
}

/**
 * Extrai (melhor esforço) a tabela de resumo do final do log:
 * cabeçalho "Total ..." seguido das linhas Dirs, Files e Bytes (ordem igual em qualquer idioma).
 */
function parseSummary(lines) {
  let headerIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^\s*Total\b/.test(lines[i])) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return null;

  const keys = ['total', 'copied', 'skipped', 'mismatch', 'failed', 'extras'];
  const rows = {};
  for (const [offset, name] of [[1, 'dirs'], [2, 'files'], [3, 'bytes']]) {
    const line = lines[headerIdx + offset];
    const colon = line ? line.indexOf(':') : -1;
    if (colon === -1) return null;
    const tokens = line.slice(colon + 1).trim().split(/\s+/);
    if (tokens.length !== keys.length || !tokens.every((t) => /^\d+$/.test(t))) return null;
    rows[name] = Object.fromEntries(keys.map((k, idx) => [k, Number(tokens[idx])]));
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Simulação (dry-run)                                                 */
/* ------------------------------------------------------------------ */

function execDryRun(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('robocopy', args, { shell: false, windowsHide: true });

    const chunks = [];
    let size = 0;
    let outputTruncated = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, SIMULATE_TIMEOUT_MS);

    child.stdout.on('data', (data) => {
      if (size < MAX_OUTPUT_BYTES) {
        chunks.push(data);
        size += data.length;
      } else {
        outputTruncated = true;
      }
    });
    child.stderr.resume();

    child.on('error', (err) => {
      clearTimeout(timer);
      const { code, message } = mapSpawnError(err);
      reject(new RobocopyError(message, { code }));
    });

    child.on('close', (exitCode) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new RobocopyError(`Simulação excedeu o tempo limite de ${Math.round(SIMULATE_TIMEOUT_MS / 1000)}s.`, { code: 'ROBOCOPY_TIMEOUT' }));
        return;
      }
      resolve({ exitCode, output: createDecoder()(Buffer.concat(chunks)), outputTruncated });
    });
  });
}

/** Converte a saída em linhas, limitando o tamanho (mantém o início e o resumo final). */
function toLogLines(output) {
  const lines = output.split(/\r?\n/);
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

  if (lines.length <= MAX_LOG_LINES) return { lines, truncated: false };

  const tailSize = 30;
  const head = lines.slice(0, MAX_LOG_LINES - tailSize - 1);
  const omitted = lines.length - head.length - tailSize;
  return {
    lines: [...head, `... (${omitted} linhas omitidas) ...`, ...lines.slice(-tailSize)],
    truncated: true,
  };
}

/** Executa `robocopy ... /L` (nada é copiado, movido ou excluído). */
async function simulate(request) {
  const args = buildArgs(request, { dryRun: true });
  if (!args.includes('/L')) {
    throw new RobocopyError('Flag /L (dry-run) ausente; execução abortada.', { code: 'DRY_RUN_FLAG_MISSING' });
  }
  const commandPreview = formatCommandPreview(args);

  const { exitCode, output, outputTruncated } = await execDryRun(args);
  const { lines, truncated } = toLogLines(output);

  if (exitCode === null || exitCode >= 8) {
    throw new RobocopyError(`Robocopy falhou na simulação (exit code ${exitCode}).`, {
      code: 'ROBOCOPY_FAILED',
      details: { exitCode, commandPreview, dryRunLog: lines.slice(-40) },
    });
  }

  return {
    commandPreview,
    dryRunLog: lines,
    dryRunLogTruncated: truncated || outputTruncated,
    exitCode,
  };
}

/* ------------------------------------------------------------------ */
/* Gerenciador de jobs (em memória)                                    */
/* ------------------------------------------------------------------ */

/** @type {Map<string, object>} jobId → job (campos iniciados por "_" são internos) */
const jobs = new Map();

const comparable = (p) => (IS_WIN ? p.toLowerCase() : p);

function pushLine(buffer, line) {
  buffer.lines.push(line);
  buffer.total += 1;
  // Descarta o excesso em lotes (evita shift() a cada linha)
  if (buffer.lines.length > JOB_LOG_MAX_LINES * 1.2) {
    buffer.lines.splice(0, buffer.lines.length - JOB_LOG_MAX_LINES);
  }
}

/** Acumula chunks em linhas completas (linhas em branco são descartadas). */
function createLineCollector(buffer) {
  const decode = createDecoder();
  let pending = '';
  const emit = (text) => {
    if (text.trim()) pushLine(buffer, text);
  };
  return {
    write(chunk) {
      pending += decode(chunk);
      const parts = pending.split(/\r?\n/);
      pending = parts.pop();
      parts.forEach(emit);
      if (pending.length > MAX_PENDING_CHARS) {
        emit(pending);
        pending = '';
      }
    },
    end() {
      emit(pending);
      pending = '';
    },
  };
}

function createJob(request, command) {
  return {
    jobId: randomUUID(),
    status: 'running',
    command,
    source: request.source,
    destination: request.destination,
    options: request.options,
    pid: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    exitCode: null,
    exitCodeInfo: null,
    summary: null,
    error: null,
    logs: {
      stdout: { lines: [], total: 0 },
      stderr: { lines: [], total: 0 },
    },
    _destKey: comparable(request.destination),
    _child: null,
    _closed: null, // Promise resolvida quando o processo termina
    _cancelRequested: false,
    _stopPromise: null,
  };
}

/** Encerra o job (idempotente). */
function finalizeJob(job, { exitCode = null, error = null } = {}) {
  if (job.finishedAt) return;

  const info = translateExitCode(exitCode);
  if (error) info.message = error.message;

  job.status = info.status;
  job.exitCode = Number.isInteger(exitCode) ? exitCode : null;
  job.exitCodeInfo = info;
  job.error = error;
  job.summary = parseSummary(job.logs.stdout.lines);
  job.finishedAt = new Date().toISOString();
}

/** Encerra o job como cancelado (idempotente) e registra a mensagem no log. */
function finalizeCancelled(job, note) {
  if (job.finishedAt) return;

  const stamp = new Date().toISOString();
  pushLine(job.logs.stdout, `[robocopy-manager] Execução cancelada pelo usuário em ${stamp}.`);
  if (note) pushLine(job.logs.stdout, `[robocopy-manager] ${note}`);

  job.status = 'cancelled';
  job.exitCode = null; // o exit code de um processo encerrado à força não tem significado de backup
  job.exitCodeInfo = { code: null, status: 'cancelled', message: 'Execução cancelada pelo usuário.', flags: [] };
  job.summary = parseSummary(job.logs.stdout.lines);
  job.finishedAt = stamp;
}

/** Remove jobs finalizados antigos e limita o total de jobs guardados. */
function pruneJobs() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.finishedAt && now - Date.parse(job.finishedAt) > JOB_TTL_MS) jobs.delete(id);
  }
  if (jobs.size <= MAX_JOBS) return;

  const finished = [...jobs.values()].filter((j) => j.finishedAt).sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt));
  for (const job of finished) {
    if (jobs.size <= MAX_JOBS) break;
    jobs.delete(job.jobId);
  }
}

function launch(job, args) {
  const out = createLineCollector(job.logs.stdout);
  const err = createLineCollector(job.logs.stderr);

  let settleClosed;
  job._closed = new Promise((resolve) => {
    settleClosed = resolve;
  });

  // Chamado quando o processo termina (ou falha ao iniciar). Idempotente.
  const close = (result) => {
    out.end();
    err.end();
    if (job._cancelRequested) finalizeCancelled(job);
    else finalizeJob(job, result);
    settleClosed();
  };

  let child;
  try {
    child = spawn('robocopy', args, { shell: false, windowsHide: true });
  } catch (e) {
    close({ error: { code: 'ROBOCOPY_SPAWN_FAILED', message: `Falha ao iniciar o Robocopy: ${e.message}` } });
    return;
  }

  job._child = child;
  job.pid = child.pid ?? null;
  child.stdout.on('data', (chunk) => out.write(chunk));
  child.stderr.on('data', (chunk) => err.write(chunk));
  child.on('error', (e) => close({ error: mapSpawnError(e) }));
  child.on('close', (code, signal) => {
    if (code === null) {
      close({ error: { code: 'ROBOCOPY_TERMINATED', message: `Processo encerrado por sinal (${signal}).` } });
    } else {
      close({ exitCode: code });
    }
  });
}

/**
 * Dispara o robocopy real (sem /L) e retorna imediatamente.
 * O andamento é consultado por getStatus(jobId).
 */
async function run(request) {
  const args = buildArgs(request, { dryRun: false });
  if (args.includes('/L')) {
    throw new RobocopyError('A flag /L não é permitida na execução real.', { code: 'DRY_RUN_FLAG_NOT_ALLOWED' });
  }

  pruneJobs();

  // Evita dois jobs escrevendo no mesmo destino ao mesmo tempo.
  // O lock é apenas "existe job running nesse destino": ao parar/finalizar o job ele é liberado.
  const destKey = comparable(request.destination);
  for (const other of jobs.values()) {
    if (other.status === 'running' && other._destKey === destKey) {
      throw new RobocopyError(`Já existe um job em execução para este destino (jobId ${other.jobId}).`, {
        code: 'JOB_ALREADY_RUNNING',
        status: 409,
        details: { jobId: other.jobId },
      });
    }
  }

  const command = formatCommandPreview(args);
  const job = createJob(request, command);
  jobs.set(job.jobId, job);
  launch(job, args);

  return { jobId: job.jobId, status: job.status, command, startedAt: job.startedAt };
}

/** Visão pública do job (sem campos internos). */
function toPublic(job, tail) {
  const end = job.finishedAt ? Date.parse(job.finishedAt) : Date.now();
  return {
    jobId: job.jobId,
    status: job.status,
    command: job.command,
    source: job.source,
    destination: job.destination,
    options: job.options,
    pid: job.pid,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationSeconds: Math.round((end - Date.parse(job.startedAt)) / 1000),
    exitCode: job.exitCode,
    exitCodeInfo: job.exitCodeInfo,
    summary: job.summary,
    error: job.error,
    logs: {
      tail,
      stdout: job.logs.stdout.lines.slice(-tail),
      stderr: job.logs.stderr.lines.slice(-tail),
      stdoutLines: job.logs.stdout.total,
      stderrLines: job.logs.stderr.total,
    },
  };
}

/** Retorna o status do job ou null se não existir. */
async function getStatus(jobId, { tail } = {}) {
  const job = jobs.get(jobId);
  if (!job) return null;

  const n = Number.isInteger(tail) && tail > 0 ? Math.min(tail, MAX_TAIL) : DEFAULT_TAIL;
  return toPublic(job, n);
}

/** Aguarda a promise por no máximo `ms`; resolve 'closed' ou 'timeout'. */
function waitFor(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  return Promise.race([promise.then(() => 'closed'), timeout]).finally(() => clearTimeout(timer));
}

/**
 * Cancela um job em execução: encerra o processo do Robocopy, marca o job como `cancelled`,
 * registra a mensagem no log e libera o lock do destino.
 *  - jobId inexistente → null
 *  - job já finalizado → RobocopyError 409 (JOB_NOT_RUNNING)
 * Chamadas simultâneas para o mesmo job compartilham a mesma operação.
 */
async function stopJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) return null;

  if (job.status !== 'running') {
    throw new RobocopyError(`O job já foi finalizado (status: ${job.status}).`, {
      code: 'JOB_NOT_RUNNING',
      status: 409,
      details: { jobId, status: job.status },
    });
  }
  if (job._stopPromise) return job._stopPromise;

  job._cancelRequested = true;
  job._stopPromise = (async () => {
    try {
      if (job._child) job._child.kill();
    } catch {
      // processo já encerrado
    }

    // O lock só é liberado depois que o processo realmente terminou (ou após o prazo)
    const outcome = await waitFor(job._closed, STOP_TIMEOUT_MS);
    if (outcome === 'timeout' && !job.finishedAt) {
      try {
        if (job._child) job._child.kill('SIGKILL');
      } catch {
        // ignora
      }
      finalizeCancelled(job, 'O processo não confirmou o encerramento dentro do prazo; o job foi marcado como cancelado.');
    }
    return toPublic(job, DEFAULT_TAIL);
  })();

  return job._stopPromise;
}

/** Item do histórico (resumo de um job). */
function toHistoryItem(job) {
  const end = job.finishedAt ? Date.parse(job.finishedAt) : Date.now();
  return {
    jobId: job.jobId,
    source: job.source,
    destination: job.destination,
    mirror: job.options.mirror === true,
    status: job.status,
    exitCode: job.exitCode,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationSeconds: Math.round((end - Date.parse(job.startedAt)) / 1000),
    command: job.command,
    stats: job.summary,
  };
}

/** Execuções recentes (em memória), da mais recente para a mais antiga. */
async function listHistory({ limit } = {}) {
  const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_HISTORY_LIMIT) : DEFAULT_HISTORY_LIMIT;
  return [...jobs.values()]
    .reverse() // empate de startedAt: o criado depois vem primeiro
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, n)
    .map(toHistoryItem);
}

module.exports = {
  RobocopyError,
  buildArgs,
  formatCommandPreview,
  translateExitCode,
  parseSummary,
  simulate,
  run,
  getStatus,
  stopJob,
  listHistory,
};
