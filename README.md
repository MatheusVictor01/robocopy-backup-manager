# Robocopy Backup Manager

Aplicação web e API REST para simular, executar, monitorar e cancelar backups via **Robocopy** no Windows Server, substituindo execuções manuais em linha de comando por um fluxo seguro, auditável e testável.

---

## Visão Geral e Problema Resolvido

Executar `robocopy` diretamente no terminal traz riscos operacionais comuns (como aplicar `/MIR` no destino errado) e pouca visibilidade sobre progresso, acentuação (`cp850`) e significado dos *Exit Codes*.

O **Robocopy Backup Manager** resolve isso com:
- **Simulação obrigatória (`/L` dry-run):** valida origem e destino, calcula quantidade de arquivos, volume em GB, estimativa de duração e exibe o comando exato antes de liberar a execução real.
- **Execução segura em segundo plano:** bloqueia execuções concorrentes no mesmo destino (`409 Conflict`), faz streaming de logs em tempo real e traduz os *Exit Codes* do Robocopy (`0–7` vs `>= 8`).
- **Controle e rastreabilidade:** cancelamento de backup em andamento (`POST /api/backup/stop/:jobId`) com liberação do destino e histórico de execuções.
- **Documentação interativa (Swagger / OpenAPI 3.0):** exemplos prontos de requisição/resposta e especificação exportável para o **Postman**.
- **Foco em QA e Testabilidade:** interface padronizada com atributos `data-testid` em todos os elementos críticos para automação E2E.

---

## Stack Tecnológica

- **Backend:** Node.js (`>= 18`), Express, `child_process.spawn`, Swagger (`swagger-jsdoc` + `swagger-ui-express`)
- **Frontend:** React 18, Vite, Tailwind CSS
- **Testes:** `node:test` (API/serviços) e Playwright (E2E em Chromium headless com mock POSIX do Robocopy)

---

## Como Rodar Localmente (Windows)

> **Nota (PowerShell):** se o Windows bloquear o comando `npm` com erro de política de execução, libere para o usuário atual antes de começar:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

### 1. Instalar e iniciar o Backend
```powershell
npm install
npm start
```
- **Swagger UI:** http://localhost:3001/api-docs
- **OpenAPI JSON (Postman → Import → Link):** http://localhost:3001/api-docs.json

### 2. Iniciar o Frontend
**Modo desenvolvimento (porta `5173` conectada na API `3001`):**
```powershell
cd frontend
npm install
npm run dev
```

**Modo integrado (tudo servido pela própria API em `http://localhost:3001`):**
```powershell
cd frontend
npm install
npm run build
cd ..
npm start
```

> Para apontar o frontend para outra URL de API, copie `frontend/.env.example` para `frontend/.env` e ajuste `VITE_API_URL`.

---

## Endpoints da API

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/backup/simulate` | Valida caminhos, varre a origem e executa `robocopy ... /L` (dry-run). |
| `POST` | `/api/backup/run` | Inicia o backup real em segundo plano e retorna `jobId` (`202` ou `409` se destino ocupado). |
| `GET` | `/api/backup/status/:jobId?tail=50` | Retorna status atual, logs (`stdout`/`stderr`) e `exitCodeInfo` traduzido. |
| `POST` | `/api/backup/stop/:jobId` | Encerra o processo em execução (`cancelled`, `exitCode: null`) e libera o destino. |
| `GET` | `/api/backup/history?limit=50` | Lista execuções recentes em memória, da mais recente para a mais antiga. |

### Mapeamento de Exit Codes do Robocopy
| Exit Code | Status na API | Significado |
|---|---|---|
| `0` | `no_changes` | Nenhuma alteração necessária entre origem e destino. |
| `1–3` | `completed` | Cópia/sincronização concluída com sucesso. |
| `4–7` | `completed_with_warnings` | Concluído com avisos (arquivos extras/incompatíveis). |
| `>= 8` | `failed` | Falha durante a cópia (erros de permissão, rede ou I/O). |
| `null` | `cancelled` | Execução interrompida pelo usuário via `/stop`. |

---

## Opções Avançadas Suportadas

- `mirror` (`/MIR`): espelhamento completo (remove no destino o que não existe na origem)
- `restartable` (`/Z`): cópia em modo reiniciável
- `threads` (`/MT:n`): cópia multithread (`1` a `128`, padrão `8`)
- `retries` (`/R:n`) e `waitSeconds` (`/W:n`): retentativas e espera em arquivos bloqueados
- `excludeDirs` (`/XD`): exclusão por nome de pasta ou caminho completo

Qualquer alteração no formulário após uma simulação invalida a prévia atual e bloqueia o botão **Confirmar e Executar** até que