import React, { useEffect, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import BackupForm from './components/BackupForm.jsx';
import SimulationSummary, { SummaryPlaceholder } from './components/SimulationSummary.jsx';
import ExecutionConsole from './components/ExecutionConsole.jsx';
import ExecutionHistory from './components/ExecutionHistory.jsx';
import { runBackup, simulateBackup, stopJob } from './api.js';
import { useApiStatus } from './hooks/useApiStatus.js';
import { useJobPolling } from './hooks/useJobPolling.js';
import { useHistory } from './hooks/useHistory.js';
import { DEFAULTS } from './utils/defaults.js';
import { parseStrictInt, validateExcludeDir } from './utils/validation.js';

const INITIAL_FORM = {
  source: '',
  destination: '',
  mirror: false,
  threads: DEFAULTS.threads,
  restartable: DEFAULTS.restartable,
  retries: DEFAULTS.retries,
  waitSeconds: DEFAULTS.waitSeconds,
  excludeDirs: [],
  excludeDraft: '', // texto digitado e ainda não adicionado (não faz parte da requisição)
};

const ADVANCED_FIELDS = ['retries', 'waitSeconds', 'excludeDraft'];

/**
 * Valida os campos que compõem a requisição (o rascunho de excludeDirs fica de fora).
 * Retorna { errors, request } — request é null se houver erro.
 */
function validateFields(form) {
  const errors = {};
  const source = form.source.trim();
  const destination = form.destination.trim();
  const threads = parseStrictInt(form.threads);
  const retries = parseStrictInt(form.retries);
  const waitSeconds = parseStrictInt(form.waitSeconds);

  if (!source) errors.source = 'Informe a pasta de origem.';
  if (!destination) errors.destination = 'Informe a pasta de destino.';
  if (source && destination && source.toLowerCase() === destination.toLowerCase()) {
    errors.destination = 'Origem e destino não podem ser iguais.';
  }
  if (!Number.isInteger(threads) || threads < 1 || threads > 128) {
    errors.threads = 'Use um número inteiro entre 1 e 128.';
  }
  if (!Number.isInteger(retries) || retries > 1000000) {
    errors.retries = 'Use um número inteiro maior ou igual a 0.';
  }
  if (!Number.isInteger(waitSeconds) || waitSeconds > 86400) {
    errors.waitSeconds = 'Use um número inteiro de segundos, maior ou igual a 0.';
  }

  const request = Object.keys(errors).length
    ? null
    : {
        source,
        destination,
        options: {
          mirror: form.mirror,
          restartable: form.restartable,
          threads,
          retries,
          waitSeconds,
          excludeDirs: [...form.excludeDirs],
        },
      };
  return { errors, request };
}

/** Validação completa do envio: campos + rascunho de excludeDirs esquecido. */
function validate(form) {
  const { errors, request } = validateFields(form);
  const draft = form.excludeDraft.trim();
  if (draft) {
    errors.excludeDraft = `"${draft}" ainda não foi adicionado. Clique em Adicionar (ou pressione Enter), ou limpe o campo.`;
  }
  return { errors, request: Object.keys(errors).length ? null : request };
}

export default function App() {
  const apiStatus = useApiStatus();

  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [simulating, setSimulating] = useState(false);
  const [simulateError, setSimulateError] = useState('');
  const [simulation, setSimulation] = useState(null); // { data, request }

  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState('');
  const [runInfo, setRunInfo] = useState(null); // { jobId, command, startedAt } do último job iniciado aqui

  const [viewJobId, setViewJobId] = useState(null); // job exibido no console
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState('');

  const { job, pollError, applyJob } = useJobPolling(viewJobId);
  const history = useHistory(20);

  // Há backup em andamento (no console ou em qualquer item do histórico)?
  const jobPending = Boolean(viewJobId) && !job && !pollError;
  const jobRunning = Boolean(jobPending || (job && job.status === "running") || history.items.some((item) => item.status === "running"));

  // Recarrega o histórico quando a API volta depois de uma falha
  useEffect(() => {
    if (apiStatus === 'online' && history.error) history.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiStatus]);

  // Recarrega o histórico quando o job exibido deixa de estar "running" (finalizou/cancelou)
  const prevJob = useRef({ id: null, status: null });
  useEffect(() => {
    if (!job) return;
    const prev = prevJob.current;
    if (prev.id === job.jobId && prev.status === 'running' && job.status !== 'running') history.refresh();
    prevJob.current = { id: job.jobId, status: job.status };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  useEffect(() => {
    setStopError('');
  }, [viewJobId]);

  // A simulação só vale para os parâmetros exatos com que foi feita (inclui excludeDirs e opções avançadas)
  const currentRequest = validateFields(form).request;
  const stale = Boolean(simulation) && JSON.stringify(simulation.request) !== JSON.stringify(currentRequest);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleAddExclude = () => {
    const value = form.excludeDraft.trim();
    const error = validateExcludeDir(value, form.excludeDirs);
    if (error) {
      setErrors((prev) => ({ ...prev, excludeDraft: error }));
      return;
    }
    setForm((prev) => ({ ...prev, excludeDirs: [...prev.excludeDirs, value], excludeDraft: '' }));
    setErrors((prev) => ({ ...prev, excludeDraft: undefined }));
  };

  const handleRemoveExclude = (dir) => {
    setForm((prev) => ({ ...prev, excludeDirs: prev.excludeDirs.filter((d) => d !== dir) }));
  };

  const handleSimulate = async (event) => {
    event.preventDefault();
    const { errors: found, request } = validate(form);
    setErrors(found);
    if (!request) {
      // Erros dentro do painel recolhido ficariam invisíveis: abre o painel
      if (ADVANCED_FIELDS.some((f) => found[f])) setAdvancedOpen(true);
      return;
    }

    setSimulating(true);
    setSimulateError('');
    setRunError('');
    try {
      const data = await simulateBackup(request);
      setSimulation({ data, request });
    } catch (err) {
      setSimulation(null);
      setSimulateError(err.message);
    } finally {
      setSimulating(false);
    }
  };

  const handleConfirmRun = async () => {
    if (!simulation || stale) return;

    setStarting(true);
    setRunError('');
    try {
      const info = await runBackup(simulation.request);
      setRunInfo(info);
      setViewJobId(info.jobId);
      history.refresh();
    } catch (err) {
      setRunError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    if (!viewJobId) return;
    setStopping(true);
    setStopError('');
    try {
      applyJob(await stopJob(viewJobId));
    } catch (err) {
      setStopError(err.message);
    } finally {
      setStopping(false);
    }
  };

  const handleViewLogs = (jobId) => {
    setViewJobId(jobId);
    requestAnimationFrame(() => {
      const panel = document.querySelector('[data-testid="panel-execution-logs"]');
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header apiStatus={apiStatus} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        {apiStatus === 'offline' && (
          <div role="alert" data-testid="api-offline-banner" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            A API não está respondendo. Verifique se o servidor está em execução (<code className="font-mono">npm start</code>, porta 3001).
          </div>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <BackupForm
            values={form}
            errors={errors}
            onChange={handleChange}
            onSubmit={handleSimulate}
            loading={simulating}
            error={simulateError}
            advancedOpen={advancedOpen}
            onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
            onAddExclude={handleAddExclude}
            onRemoveExclude={handleRemoveExclude}
          />

          {simulation ? (
            <SimulationSummary
              simulation={simulation}
              stale={stale}
              busy={jobRunning}
              starting={starting}
              onConfirm={handleConfirmRun}
              runError={runError}
            />
          ) : (
            <SummaryPlaceholder />
          )}
        </div>
      </main>

      <div className="mt-auto">
        <ExecutionConsole
          jobId={viewJobId}
          runInfo={runInfo && runInfo.jobId === viewJobId ? runInfo : null}
          job={job}
          pollError={pollError}
          onStop={handleStop}
          stopping={stopping}
          stopError={stopError}
        />
        <ExecutionHistory
          items={history.items}
          loading={history.loading}
          error={history.error}
          selectedJobId={viewJobId}
          onViewLogs={handleViewLogs}
          onRefresh={history.refresh}
        />
      </div>
    </div>
  );
}
