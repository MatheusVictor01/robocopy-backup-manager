import React from 'react';
import { Alert, Card, Spinner } from './ui.jsx';
import { DEFAULTS } from '../utils/defaults.js';

const inputBase =
  'mt-1.5 block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2';
const inputOk = 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-200';
const inputBad = 'border-red-400 focus:border-red-500 focus:ring-red-200';

function FieldError({ message, testId }) {
  return message ? (
    <p data-testid={testId} className="mt-1 text-xs text-red-600">
      {message}
    </p>
  ) : null;
}

/** Quantidade de opções avançadas diferentes do padrão (para o selo do botão). */
function countCustomized(values) {
  return [
    values.excludeDirs.length > 0,
    values.restartable !== DEFAULTS.restartable,
    values.retries.trim() !== DEFAULTS.retries,
    values.waitSeconds.trim() !== DEFAULTS.waitSeconds,
  ].filter(Boolean).length;
}

function AdvancedOptions({ values, errors, onChange, open, onToggle, onAddExclude, onRemoveExclude }) {
  const customized = countCustomized(values);

  const handleExcludeKeyDown = (event) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault(); // Enter adiciona o item; não envia o formulário
      onAddExclude();
    }
  };

  return (
    <div className="rounded-xl border border-slate-200">
      <button
        type="button"
        data-testid="btn-toggle-advanced"
        aria-expanded={open}
        aria-controls="advanced-options-panel"
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-xl px-4 py-3 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Opções avançadas
          {customized > 0 && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200">
              {customized} {customized === 1 ? 'alteração' : 'alterações'}
            </span>
          )}
        </span>
        <svg
          viewBox="0 0 24 24"
          className={`h-4 w-4 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {/* `hidden` (sem classes de display neste elemento) mantém o painel no DOM, porém invisível */}
      <div
        id="advanced-options-panel"
        data-testid="panel-advanced-options"
        data-state={open ? 'open' : 'closed'}
        hidden={!open}
        className="border-t border-slate-200 px-4 py-4"
      >
        <div className="space-y-5">
          {/* excludeDirs */}
          <div>
            <label htmlFor="exclude-dir" className="text-sm font-medium text-slate-700">
              Pastas ignoradas (/XD)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="exclude-dir"
                type="text"
                data-testid="input-exclude-dir"
                value={values.excludeDraft}
                onChange={(e) => onChange('excludeDraft', e.target.value)}
                onKeyDown={handleExcludeKeyDown}
                placeholder="node_modules, .git, tmp*, C:\Dados\Temp"
                autoComplete="off"
                spellCheck={false}
                className={`block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  errors.excludeDraft ? inputBad : inputOk
                }`}
              />
              <button
                type="button"
                data-testid="btn-add-exclude-dir"
                onClick={onAddExclude}
                className="shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
              >
                Adicionar
              </button>
            </div>
            <FieldError message={errors.excludeDraft} testId="error-exclude-dir" />
            <p className="mt-1 text-xs text-slate-500">
              Nome ou padrão com curingas (<code className="rounded bg-slate-100 px-1">node_modules</code>,{' '}
              <code className="rounded bg-slate-100 px-1">tmp*</code>) ou caminho absoluto. Pressione Enter para adicionar.
            </p>

            <ul data-testid="list-exclude-dirs" aria-label="Pastas ignoradas" className="mt-2 flex flex-wrap gap-2">
              {values.excludeDirs.map((dir) => (
                <li
                  key={dir}
                  data-testid="item-exclude-dir"
                  data-value={dir}
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-xs text-slate-800 ring-1 ring-slate-200"
                >
                  <span className="truncate font-mono">{dir}</span>
                  <button
                    type="button"
                    data-testid="btn-remove-exclude-dir"
                    aria-label={`Remover ${dir}`}
                    onClick={() => onRemoveExclude(dir)}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                  >
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
            {values.excludeDirs.length === 0 && <p className="mt-2 text-xs text-slate-400">Nenhuma pasta ignorada.</p>}
          </div>

          {/* restartable */}
          <div className="flex items-start gap-3">
            <input
              id="restartable"
              type="checkbox"
              data-testid="toggle-restartable"
              checked={values.restartable}
              onChange={(e) => onChange('restartable', e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-indigo-600"
            />
            <div>
              <label htmlFor="restartable" className="cursor-pointer text-sm font-medium text-slate-700">
                Modo reiniciável (/Z)
              </label>
              <p className="text-xs text-slate-500">Permite retomar arquivos interrompidos; pode reduzir a velocidade da cópia.</p>
            </div>
          </div>

          {/* retries / wait */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="retries" className="text-sm font-medium text-slate-700">
                Tentativas (/R)
              </label>
              <input
                id="retries"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                data-testid="input-retries"
                value={values.retries}
                onChange={(e) => onChange('retries', e.target.value)}
                className={`${inputBase} ${errors.retries ? inputBad : inputOk}`}
              />
              <p className="mt-1 text-xs text-slate-500">Novas tentativas por arquivo com falha (padrão 3).</p>
              <FieldError message={errors.retries} testId="error-retries" />
            </div>
            <div>
              <label htmlFor="wait-seconds" className="text-sm font-medium text-slate-700">
                Espera entre tentativas em segundos (/W)
              </label>
              <input
                id="wait-seconds"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                data-testid="input-wait-seconds"
                value={values.waitSeconds}
                onChange={(e) => onChange('waitSeconds', e.target.value)}
                className={`${inputBase} ${errors.waitSeconds ? inputBad : inputOk}`}
              />
              <p className="mt-1 text-xs text-slate-500">Intervalo entre as tentativas (padrão 5 s).</p>
              <FieldError message={errors.waitSeconds} testId="error-wait-seconds" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BackupForm({
  values,
  errors,
  onChange,
  onSubmit,
  loading,
  error,
  advancedOpen,
  onToggleAdvanced,
  onAddExclude,
  onRemoveExclude,
}) {
  return (
    <Card>
      <h2 className="text-base font-semibold text-slate-900">Configuração do backup</h2>
      <p className="mt-1 text-sm text-slate-500">
        Informe origem e destino (ex.: <code className="rounded bg-slate-100 px-1 text-xs">C:\Dados</code> ou{' '}
        <code className="rounded bg-slate-100 px-1 text-xs">\\servidor\share</code>) e simule antes de executar.
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-5 space-y-5">
        <div>
          <label htmlFor="source" className="text-sm font-medium text-slate-700">
            Pasta de Origem
          </label>
          <input
            id="source"
            type="text"
            data-testid="input-source-path"
            value={values.source}
            onChange={(e) => onChange('source', e.target.value)}
            placeholder="C:\Dados"
            autoComplete="off"
            spellCheck={false}
            className={`${inputBase} ${errors.source ? inputBad : inputOk}`}
          />
          <FieldError message={errors.source} />
        </div>

        <div>
          <label htmlFor="destination" className="text-sm font-medium text-slate-700">
            Pasta de Destino
          </label>
          <input
            id="destination"
            type="text"
            data-testid="input-dest-path"
            value={values.destination}
            onChange={(e) => onChange('destination', e.target.value)}
            placeholder="D:\Backup\Dados"
            autoComplete="off"
            spellCheck={false}
            className={`${inputBase} ${errors.destination ? inputBad : inputOk}`}
          />
          <FieldError message={errors.destination} />
        </div>

        <div className={`rounded-xl border p-4 transition-colors ${values.mirror ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
          <div className="flex items-start gap-3">
            <input
              id="mirror"
              type="checkbox"
              role="switch"
              data-testid="toggle-mirror-mode"
              checked={values.mirror}
              onChange={(e) => onChange('mirror', e.target.checked)}
              className="relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-slate-300 transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-red-600 checked:before:translate-x-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 focus-visible:ring-offset-2"
            />
            <div>
              <label htmlFor="mirror" className="cursor-pointer text-sm font-medium text-slate-800">
                Modo Espelho (/MIR)
              </label>
              <p data-testid="mirror-warning" className={`mt-1 text-xs text-red-700 ${values.mirror ? 'font-semibold' : ''}`}>
                ⚠ Atenção: o modo espelho <strong>exclui do destino</strong> todos os arquivos e pastas que não existem na origem.
                {values.mirror ? ' Modo espelho ATIVO — revise a simulação com cuidado antes de executar.' : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="max-w-xs">
          <label htmlFor="threads" className="text-sm font-medium text-slate-700">
            Threads (/MT)
          </label>
          <input
            id="threads"
            type="number"
            inputMode="numeric"
            min={1}
            max={128}
            step={1}
            data-testid="input-threads-count"
            value={values.threads}
            onChange={(e) => onChange('threads', e.target.value)}
            className={`${inputBase} ${errors.threads ? inputBad : inputOk}`}
          />
          <p className="mt-1 text-xs text-slate-500">Cópia multithread, de 1 a 128 (padrão 8).</p>
          <FieldError message={errors.threads} />
        </div>

        <AdvancedOptions
          values={values}
          errors={errors}
          onChange={onChange}
          open={advancedOpen}
          onToggle={onToggleAdvanced}
          onAddExclude={onAddExclude}
          onRemoveExclude={onRemoveExclude}
        />

        {error && (
          <Alert variant="error" data-testid="error-simulate">
            <strong className="font-semibold">Falha na simulação.</strong> {error}
          </Alert>
        )}

        <button
          type="submit"
          data-testid="btn-simulate-backup"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading && <Spinner />}
          {loading ? 'Simulando…' : 'Simular Backup'}
        </button>
      </form>
    </Card>
  );
}
