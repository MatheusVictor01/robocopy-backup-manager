import React from 'react';
import { Alert } from './ui.jsx';
import { formatDateTime, formatDuration } from '../utils/format.js';
import { statusLabel } from '../utils/status.js';

const BADGE = {
  running: 'bg-sky-50 text-sky-700 ring-sky-200',
  no_changes: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  completed_with_warnings: 'bg-amber-50 text-amber-700 ring-amber-200',
  failed: 'bg-red-50 text-red-700 ring-red-200',
  cancelled: 'bg-orange-50 text-orange-700 ring-orange-200',
};

export default function ExecutionHistory({ items, loading, error, selectedJobId, onViewLogs, onRefresh }) {
  return (
    <section data-testid="panel-execution-history" className="border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-6xl px-6 py-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Histórico de Execuções</h2>
            <p className="text-xs text-slate-500">Execuções recentes guardadas em memória pelo servidor (perdidas ao reiniciá-lo).</p>
          </div>
          <button
            type="button"
            data-testid="btn-refresh-history"
            onClick={onRefresh}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 disabled:opacity-60"
          >
            {loading ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>

        {error && (
          <div className="mt-4">
            <Alert variant="error" data-testid="error-history">
              <strong className="font-semibold">Não foi possível carregar o histórico.</strong> {error}
            </Alert>
          </div>
        )}

        {!error && items.length === 0 && !loading && (
          <p data-testid="history-empty" className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-400">
            Nenhuma execução registrada ainda.
          </p>
        )}

        <ul data-testid="list-execution-history" className={`mt-4 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 ${items.length ? '' : 'hidden'}`}>
          {items.map((item) => {
            const selected = item.jobId === selectedJobId;
            return (
              <li
                key={item.jobId}
                data-testid="item-history-job"
                data-job-id={item.jobId}
                data-status={item.status}
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${selected ? 'bg-indigo-50' : 'bg-white'}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span data-testid="history-status" className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ring-1 ${BADGE[item.status] || BADGE.failed}`}>
                      {statusLabel(item.status)}
                    </span>
                    <span data-testid="history-exit-code" className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700">
                      Exit Code {item.exitCode ?? '—'}
                    </span>
                    {item.mirror && <span className="rounded-md bg-red-50 px-2 py-0.5 font-mono font-semibold text-red-700 ring-1 ring-red-200">/MIR</span>}
                    <span data-testid="history-datetime" className="text-slate-500">
                      {formatDateTime(item.startedAt)} · {formatDuration(item.durationSeconds)}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate font-mono text-xs text-slate-700" title={`${item.source} → ${item.destination}`}>
                    <span data-testid="history-source">{item.source}</span>
                    <span className="mx-2 text-slate-400">→</span>
                    <span data-testid="history-destination">{item.destination}</span>
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="btn-view-history-logs"
                  onClick={() => onViewLogs(item.jobId)}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                >
                  Ver logs
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
