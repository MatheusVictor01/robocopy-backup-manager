const intFormatter = new Intl.NumberFormat('pt-BR');
const gbFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

export const formatInt = (n) => intFormatter.format(Number.isFinite(n) ? n : 0);

/** Tamanho em GB; valores mínimos não são mostrados como "0". */
export function formatGB(totalSizeGB, totalBytes = 0) {
  if (totalBytes > 0 && totalSizeGB < 0.001) return '< 0,001 GB';
  return `${gbFormatter.format(totalSizeGB || 0)} GB`;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 1) return '< 1 s';
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} min ${r} s` : `${m} min`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

export function formatDateTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}
