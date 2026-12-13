// Rótulos (pt-BR) dos status de um job
export const STATUS_LABEL = {
  running: 'Executando',
  no_changes: 'Sem alterações',
  completed: 'Concluído',
  completed_with_warnings: 'Concluído com alertas',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

export const statusLabel = (status) => STATUS_LABEL[status] || status;
