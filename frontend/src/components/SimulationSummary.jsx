import React, { useState } from 'react';
import { Alert, Card, Spinner } from './ui.jsx';
import { formatDuration, formatGB, formatInt } from '../utils/format.js';

function Stat({ label, value, testId }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd data-testid={testId} className="mt-1 text-xl font-semibold text-slate-900">
        {value}
      </dd>
    </div>
  );
}

export function SummaryPlaceholder() {
  return (
    <Card className="flex min-h-[16rem] flex-col items-center justify-center border-dashed text-center">
      <p className="text-sm font-medium text-slate-600">Resumo da Simulação</p>
      <p className="mt-1 max-w-xs text-sm text-slate-400">
        Preencha o formulário e clique em “Simular Backup” para ver o que será processado antes de executar.
      </p>
    </Card>
  );
}

export default function SimulationSummary({ simulation, stale, busy, starting, onConfirm, runError }) {
  const [copied, setCopied] = useState(false);
  const { data, request } = simulation;
  const logLines = data.dryRunLog || [];

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(data.commandPreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard indisponível
    }
  };

  const mirror = request.options.mirror;

  return (
    <Card data-testid="card-simulation-summary">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Resumo da Simulação</h2>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
          Dry-run (/L) concluído
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Arquivos analisados" value={formatInt(data.totalFiles)} testId="summary-total-files" />
        <Stat label="Tamanho total" value={formatGB(data.totalSizeGB, data.totalBytes)} testId="summary-total-size" />
        <Stat label="Tempo estimado" value={formatDuration(data.estimatedSeconds)} testId="summary-estimated-time" />
      </dl>
      <p className="mt-2 text-xs text-slate-400">
        A estimativa de tempo é aproximada (vazão média e custo por arquivo) e depende do disco e da rede.
      </p>

      <div className="mt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-slate-700">Comando Robocopy (preview)</h3>
          <button type="button" onClick={copyCommand} className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
            {copied ? 'Copiado!' : 'Copiar'}
          </button>
        </div>
        <pre
          data-testid="summary-command-preview"
          className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100"
        >
          {data.commandPreview}
        </pre>
        <p className="mt-1 text-xs text-slate-400">Na execução real a flag /L é removida.</p>
      </div>

      {logLines.length > 0 && (
        <details className="mt-4 rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-slate-600">
            Log da simulação ({formatInt(logLines.length)} linhas{data.dryRunLogTruncated ? ', truncado' : ''})
          </summary>
          <pre className="max-h-56 overflow-auto border-t border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700">
            {logLines.join('\n')}
          </pre>
        </details>
      )}

      <div className="mt-5 space-y-3">
        {mirror && (
          <Alert variant="error" data-testid="summary-mirror-warning">
            <strong className="font-semibold">Modo espelho (/MIR) ativo:</strong> arquivos e pastas que existem apenas no destino
            serão <strong>excluídos</strong> na execução.
          </Alert>
        )}
        {stale && (
          <Alert variant="warning" data-testid="summary-stale-warning">
            Os parâmetros foram alterados após a simulação. Simule novamente para poder executar.
          </Alert>
        )}
        {runError && (
          <Alert variant="error" data-testid="error-run">
            <strong className="font-semibold">Não foi possível iniciar o backup.</strong> {runError}
          </Alert>
        )}

        <button
          type="button"
          data-testid="btn-confirm-run"
          onClick={onConfirm}
          disabled={stale || busy || starting}
          className={`inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
            mirror ? 'bg-red-600 hover:bg-red-700 focus-visible:ring-red-300' : 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-300'
          }`}
        >
          {starting && <Spinner />}
          {starting ? 'Iniciando…' : busy ? 'Backup em execução…' : 'Confirmar e Executar'}
        </button>
      </div>
    </Card>
  );
}
