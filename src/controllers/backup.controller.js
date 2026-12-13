'use strict';

const fsService = require('../services/fs.service');
const robocopyService = require('../services/robocopy.service');

const DEFAULT_OPTIONS = {
  mirror: false,
  restartable: true,
  threads: 8,
  retries: 3,
  waitSeconds: 5,
  excludeDirs: [],
};

/**
 * Valida o formato do body e aplica os valores padrão. Retorna { value } ou { error }.
 */
function parseRequest(body) {
  const { source, destination } = body || {};
  const options = { ...DEFAULT_OPTIONS, ...((body && body.options) || {}) };

  if (typeof source !== 'string' || !source.trim() || typeof destination !== 'string' || !destination.trim()) {
    return { error: 'Os campos "source" e "destination" são obrigatórios (string).' };
  }
  if (typeof options.mirror !== 'boolean' || typeof options.restartable !== 'boolean') {
    return { error: '"mirror" e "restartable" devem ser booleanos.' };
  }
  if (!Number.isInteger(options.threads) || options.threads < 1 || options.threads > 128) {
    return { error: '"threads" deve ser um inteiro entre 1 e 128.' };
  }
  if (!Number.isInteger(options.retries) || options.retries < 0) {
    return { error: '"retries" deve ser um inteiro >= 0.' };
  }
  if (!Number.isInteger(options.waitSeconds) || options.waitSeconds < 0) {
    return { error: '"waitSeconds" deve ser um inteiro >= 0.' };
  }
  if (!Array.isArray(options.excludeDirs) || !options.excludeDirs.every((d) => typeof d === 'string')) {
    return { error: '"excludeDirs" deve ser um array de strings.' };
  }

  return { value: { source, destination, options } };
}

function badRequest(res, message) {
  return res.status(400).json({ error: 'Requisição inválida', message });
}

/**
 * Valida o body e os caminhos (fs.service) e devolve a requisição normalizada.
 */
async function buildValidatedRequest(body) {
  const { value, error } = parseRequest(body);
  if (error) return { error };

  const checked = await fsService.validatePaths(value.source, value.destination, value.options.excludeDirs);
  return {
    request: {
      source: checked.source,
      destination: checked.destination,
      options: { ...value.options, excludeDirs: checked.excludeDirs },
    },
  };
}

async function simulate(req, res, next) {
  try {
    const { request, error } = await buildValidatedRequest(req.body);
    if (error) return badRequest(res, error);

    const [scan, dryRun] = await Promise.all([
      fsService.scanDirectory(request.source, {
        excludeDirs: request.options.excludeDirs,
        threads: request.options.threads,
      }),
      robocopyService.simulate(request),
    ]);

    res.status(200).json({
      totalFiles: scan.totalFiles,
      totalSizeGB: scan.totalSizeGB,
      estimatedSeconds: scan.estimatedSeconds,
      commandPreview: dryRun.commandPreview,
      dryRunLog: dryRun.dryRunLog,
      dryRunLogTruncated: dryRun.dryRunLogTruncated,
      exitCode: dryRun.exitCode,
      totalBytes: scan.totalBytes,
      totalDirs: scan.totalDirs,
      skipped: scan.skipped,
    });
  } catch (err) {
    next(err);
  }
}

async function run(req, res, next) {
  try {
    const { request, error } = await buildValidatedRequest(req.body);
    if (error) return badRequest(res, error);

    const result = await robocopyService.run(request);
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

function parsePositiveInt(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

async function status(req, res, next) {
  try {
    const job = await robocopyService.getStatus(req.params.jobId, { tail: parsePositiveInt(req.query && req.query.tail) });
    if (!job) {
      return res.status(404).json({ error: 'Job não encontrado', message: `jobId "${req.params.jobId}" inexistente.` });
    }
    res.status(200).json(job);
  } catch (err) {
    next(err);
  }
}

async function stop(req, res, next) {
  try {
    const job = await robocopyService.stopJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Job não encontrado', message: `jobId "${req.params.jobId}" inexistente.` });
    }
    res.status(200).json(job);
  } catch (err) {
    next(err);
  }
}

async function history(req, res, next) {
  try {
    const items = await robocopyService.listHistory({ limit: parsePositiveInt(req.query && req.query.limit) });
    res.status(200).json(items);
  } catch (err) {
    next(err);
  }
}

module.exports = { simulate, run, status, stop, history };
