import React from 'react';
import { DOCS_URL } from '../api.js';

const STATUS = {
  checking: { label: 'Verificando…', dot: 'bg-slate-400 animate-pulse', pill: 'bg-slate-100 text-slate-600 ring-slate-200' },
  online: { label: 'Online', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  offline: { label: 'Offline', dot: 'bg-red-500', pill: 'bg-red-50 text-red-700 ring-red-200' },
};

export default function Header({ apiStatus }) {
  const s = STATUS[apiStatus] || STATUS.checking;

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <ellipse cx="12" cy="5" rx="8" ry="3" />
              <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
              <path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight text-slate-900">Robocopy Backup Manager</h1>
            <p className="text-xs text-slate-500">Gerenciamento de backups no Windows Server</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            data-testid="api-status-indicator"
            data-status={apiStatus}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ring-1 ${s.pill}`}
          >
            <span className={`h-2 w-2 rounded-full ${s.dot}`} />
            API: {s.label}
          </span>
          <a
            data-testid="link-api-docs"
            href={DOCS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Documentação Swagger
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 3h7v7M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
            </svg>
          </a>
        </div>
      </div>
    </header>
  );
}
