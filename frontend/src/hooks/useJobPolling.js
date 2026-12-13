import { useCallback, useEffect, useState } from 'react';
import { getJobStatus } from '../api.js';

/**
 * Faz polling em GET /api/backup/status/:jobId enquanto o job estiver "running".
 * Retorna { job, pollError, applyJob }:
 *  - pollError: { fatal, message } | null
 *  - applyJob(data): atualiza o job com uma resposta já obtida (ex.: retorno do stop)
 */
export function useJobPolling(jobId, { intervalMs = 1500, tail = 300 } = {}) {
  const [job, setJob] = useState(null);
  const [pollError, setPollError] = useState(null);

  useEffect(() => {
    setJob(null);
    setPollError(null);
    if (!jobId) return undefined;

    let cancelled = false;
    let timer;

    const tick = async () => {
      try {
        const data = await getJobStatus(jobId, tail);
        if (cancelled) return;
        setJob(data);
        setPollError(null);
        if (data.status === 'running') timer = setTimeout(tick, intervalMs);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 404) {
          setPollError({ fatal: true, message: 'Job não encontrado no servidor (ele pode ter sido reiniciado).' });
          return;
        }
        setPollError({ fatal: false, message: err.message });
        timer = setTimeout(tick, Math.min(intervalMs * 2, 5000));
      }
    };

    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId, intervalMs, tail]);

  const applyJob = useCallback((data) => {
    setJob(data);
    setPollError(null);
  }, []);

  return { job, pollError, applyJob };
}
