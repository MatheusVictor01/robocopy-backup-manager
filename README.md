# Robocopy Backup API

```bash
npm install
npm start
```

- Swagger UI: http://localhost:3001/api-docs
- OpenAPI JSON (Postman → Import → Link): http://localhost:3001/api-docs.json

## Estado
- `POST /api/backup/simulate`: **real** (valida caminhos, varre a origem e executa `robocopy ... /L`).
- `POST /api/backup/run`: **real** (spawn do `robocopy` sem `/L`; retorna `jobId` e o comando na hora).
- `GET /api/backup/status/:jobId?tail=50`: status, exit code traduzido e últimas linhas de stdout/stderr.
- `POST /api/backup/stop/:jobId`: cancela um job `running` (mata o processo, status `cancelled`, mensagem no log e libera o destino). 404 se não existir; 409 se já finalizou.
- `GET /api/backup/history?limit=50`: execuções em memória, da mais recente para a mais antiga.

### Exit codes
| Exit code | Status |
|---|---|
| 0 | `no_changes` |
| 1–3 | `completed` |
| 4–7 | `completed_with_warnings` |
| ≥ 8 | `failed` |
| (cancelado por `stop`) | `cancelled` (exit code nulo) |

Jobs ficam só em memória (perdidos ao reiniciar o servidor).

## Variáveis de ambiente (opcionais)
| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | 3001 | Porta do servidor |
| `SIMULATE_TIMEOUT_MS` | 300000 | Tempo limite do dry-run |
| `ROBOCOPY_OUTPUT_ENCODING` | cp850 | Decodificação da saída (`cp850`, `latin1`, `utf8`) |
| `ESTIMATE_THROUGHPUT_MB_S` | 100 | Vazão usada na estimativa de tempo |
| `ESTIMATE_PER_FILE_MS` | 5 | Custo por arquivo na estimativa |
| `JOB_LOG_MAX_LINES` | 5000 | Linhas de log guardadas por stream e por job |
| `JOB_TTL_MS` | 86400000 | Retenção dos jobs finalizados (24 h) |
| `MAX_JOBS` | 200 | Máximo de jobs guardados em memória |
| `STOP_TIMEOUT_MS` | 5000 | Espera pelo encerramento do processo no `stop` (depois, SIGKILL e o job é marcado como cancelado) |

## Interface web (`frontend/`)

React + Tailwind CSS (Vite), em português.

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173  (usa a API em http://localhost:3001)
```

Para servir a interface pela própria API (http://localhost:3001):

```bash
cd frontend && npm run build
cd .. && npm start
```

Outra URL de API: copie `frontend/.env.example` para `frontend/.env` e ajuste `VITE_API_URL`.

### Opções avançadas na interface
O painel "Opções avançadas" expõe `excludeDirs` (/XD), `restartable` (/Z), `retries` (/R) e `waitSeconds` (/W).
Qualquer alteração depois de uma simulação invalida a prévia e bloqueia "Confirmar e Executar" até nova simulação.

## Testes automatizados

Usam um `robocopy` **falso** (`tests/fake-bin/robocopy`), portanto rodam em Linux/macOS/WSL/CI (não no Windows puro).

```bash
npm install
npm test                 # backend (node:test): stop, lock de destino, histórico, exit codes
npm run test:e2e         # Chromium headless (Playwright) + interface + API
```

O e2e precisa de `npm install` em `frontend/` e `npx playwright install chromium`. Ele empacota a interface com
esbuild (sem o CSS do Tailwind, só o comportamento) e usa o servidor Express real quando as dependências estão
instaladas.
