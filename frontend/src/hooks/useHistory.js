import { useCallback, useEffect, useRef, useState } from 'react';
import { getHistory } from '../api.js';

/**
 * Histórico de execuções (GET /api/backup/history).
 * Carrega ao montar; `refresh()` recarrega. Enquanto houver job "running" no histórico,
 * recarrega a cada `pollMs` para não perder o término de jobs que não estão no console.
 */
export function useHistory(limit = 20, pollMs = 4000) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const data = await getHistory(limit);
      if (mine !== seq.current) return; // resposta antiga
      setItems(Array.isArray(data) ? data : []);
      setError('');
    } catch (err) {
      if (mine === seq.current) setError(err.message);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const hasRunning = items.some((item) => item.status === 'running');
  useEffect(() => {
    if (!hasRunning) return undefined;
    const timer = setInterval(refresh, pollMs);
    return () => clearInterval(timer);
  }, [hasRunning, refresh, pollMs]);

  return { items, loading, error, refresh };
}
