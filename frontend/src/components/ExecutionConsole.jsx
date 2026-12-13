import React, { useEffect, useMemo, useRef } from 'react';
import { Spinner } from './ui.jsx';
import { formatDuration, formatInt } from '../utils/format.js';
import { statusLabel } from '../utils/status.js';

const META = {
  running: { cls: 'bg-sky-500/15 text-sky-300 ring-sky-400/30', dot: 'bg-sky-400 animate-pulse', text: 'text-sky-300' },
  no_changes: { cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  completed: { cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  completed_with_warnings: { cls: 'bg-amber-500/15 text-amber-300 ring-amber-400/30', dot: 'bg-amber-400', text: 'text-amber-300' },
  failed: { cls: 'bg-red-500/15 text-red-300 ring-red-400/30', dot: 'bg-red-400', text: 'text-red-400' },
  cancelled: { cls: 'bg-orange-500/15 text-orange-300 ring-orange-400/30', dot: 'bg-orange-400', text: 'text-orange-300' },
};

const MANAGER_PREFIX = '[robocopy-manager]';

export default function ExecutionConsole({ jobId, runInfo, job, pollError, onStop, stopping, stopError }) {
  const scrollRef = useRef(null);
  const stickToBottom = useRef(true);

  const meta = job ? META[job.status] || META.failed : null;
  const running = Boolean(job && job.status === 'running');
  const finished = Boolean(job && job.status !== 'running');
  const command = (job && job.command) || (runInfo && runInfo.command) || '';

  const stdout = job ? job.logs.stdout : [];
  const stderr = job ? job.logs.stderr : [];
  const omitted = job ? Math.max(0, job.logs.stdoutLines - stdout.length) : 0;
  const lineCount = stdout.length + stderr.length;

  const summary = useMemo(() => {
    if (!job || !job.summary) return null;
    const { files } = job.summary;
    return `${formatInt(files.copied)} de ${formatInt(files.total)} arquivos copiados · ${formatInt(files.failed)} falhas`;
  }, [job]);

  useEffect(() => {
    stickToBottom.current = true;
  }, [jobId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [lineCount, finished, jobId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  return (
    <section className="border-t border-slate-800 bg-slate-950">
      <div data-testid="panel-execution-logs" data-job-status={job ? job.status : jobId ? 'starting' : 'idle'} data-job-id={jobId || ''} className="mx-auto max-w-6xl px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-100">Console de execução</h2>
            {jobId && <span className="font-mono text-xs text-slate-500">job {jobId.slice(0, 8)}</span>}
            {meta && (
              <span data-testid="badge-job-status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${meta.cls}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                {statusLabel(job.status)}
              </span>
            )}
            {finished && job.status !== 'cancelled' && (
              <span data-testid="badge-exit-code" className={`inline-flex items-center rounded-md px-2.5 py-0.5 font-mono text-xs font-semibold ring-1 ${meta.cls}`}>
                Exit Code {job.exitCode ?? '—'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {job && (
              <div className="text-xs text-slate-500">
                {summary && <span className="mr-3">{summary}</span>}
                Duração: {formatDuration(job.durationSeconds)}
              </div>
            )}
            <button
              type="button"
              data-testid="btn-stop-backup"
              onClick={onStop}
              disabled={!running || stopping}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {stopping ? (
                <Spinner className="h-3 w-3" />
              ) : (
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true">
                  <rect x="5" y="5" width="14" height="14" rx="2" />
                </svg>
              )}
              {stopping ? 'Parando…' : 'Parar'}
            </button>
          </div>
        </div>
        {stopError && (
          <p data-testid="error-stop" role="alert" className="mt-2 text-xs text-red-400">
            Não foi possível parar o backup: {stopError}
          </p>
        )}

        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="mt-3 h-72 overflow-y-auto rounded-lg border border-slate-800 bg-black/60 p-3 font-mono text-xs leading-relaxed text-slate-300"
        >
          {!jobId && <p className="text-slate-600">Nenhuma execução iniciada. Os logs aparecerão aqui em tempo real.</p>}

          {jobId && command && <p className="mb-2 break-all text-emerald-400">$ {command}</p>}
          {jobId && !job && !pollError && <p className="text-slate-500">Carregando…</p>}

          {omitted > 0 && <p className="text-slate-600">… {formatInt(omitted)} linhas anteriores omitidas</p>}
          {stdout.map((line, i) => (
            <p key={`o${i}`} className={`whitespace-pre-wrap break-all ${line.startsWith(MANAGER_PREFIX) ? 'font-semibold text-orange-300' : ''}`}>
              {line}
            </p>
          ))}
          {stderr.map((line, i) => (
            <p key={`e${i}`} className="whitespace-pre-wrap break-all text-red-400">
              <span className="mr-2 rounded bg-red-500/20 px-1 text-[10px] font-semibold text-red-300">ERR</span>
              {line}
            </p>
          ))}

          {finished && (
            <div className="mt-3 border-t border-slate-800 pt-2">
              <p className={meta.text}>▸ {job.exitCodeInfo ? job.exitCodeInfo.message : 'Processo finalizado.'}</p>
              {job.exitCodeInfo &&
                job.exitCodeInfo.flags.map((flag) => (
                  <p key={flag} className="pl-3 text-slate-400">
                    – {flag}
                  </p>
                ))}
              {job.error && <p className="mt-1 text-red-400">Erro: {job.error.message}</p>}
            </div>
          )}

          {pollError && (
            <p className={`mt-2 ${pollError.fatal ? 'text-red-400' : 'text-amber-300'}`}>
              {pollError.fatal ? '✖' : '⚠'} {pollError.message}
              {!pollError.fatal && ' Tentando reconectar…'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
