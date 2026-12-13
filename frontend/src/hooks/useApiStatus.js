import { useEffect, useState } from 'react';
import { pingApi } from '../api.js';

/** 'checking' | 'online' | 'offline' — verificado periodicamente. */
export function useApiStatus(intervalMs = 10000) {
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    let cancelled = false;
    let timer;

    const check = async () => {
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 4000);
      try {
        await pingApi(controller.signal);
        if (!cancelled) setStatus('online');
      } catch {
        if (!cancelled) setStatus('offline');
      } finally {
        clearTimeout(abortTimer);
        if (!cancelled) timer = setTimeout(check, intervalMs);
      }
    };

    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [intervalMs]);

  return status;
}
