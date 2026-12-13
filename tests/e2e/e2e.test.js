'use strict';

/**
 * Teste e2e (Chromium headless / Playwright): interface React + API real (com robocopy falso).
 * Valida cancelamento, liberação do lock de destino e atualização do histórico.
 *
 * Requisitos: sistema POSIX; `npm i` na raiz e em frontend/ (react, esbuild, playwright)
 * e `npx playwright install chromium`.  Execução: npm run test:e2e
 */
process.env.STOP_TIMEOUT_MS = '1500';
process.env.PATH = `${require('path').join(__dirname, '..', 'fake-bin')}${require('path').delimiter}${process.env.PATH}`;

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { startApi } = require('./api-server');

const ROOT = path.join(__dirname, '..', '..');
const API = 'http://localhost:3001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function requireFrom(name) {
  for (const dir of [path.join(ROOT, 'frontend'), ROOT]) {
    try {
      return require(require.resolve(name, { paths: [dir] }));
    } catch {
      // tenta o próximo
    }
  }
  return require(name); // NODE_PATH / global
}

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  → ${extra}` : ''}`);
  if (!cond) failures += 1;
};

async function waitUntil(fn, { timeout = 10000, interval = 100, label = 'condição' } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(interval);
  }
  throw new Error(`timeout aguardando: ${label}`);
}

async function api(method, route, body) {
  const res = await fetch(`${API}${route}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function bundleFrontend(outDir) {
  const esbuild = requireFrom('esbuild');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'frontend', 'src', 'main.jsx')],
    bundle: true,
    format: 'esm',
    jsx: 'automatic',
    loader: { '.js': 'jsx' },
    outfile: path.join(outDir, 'app.js'),
    define: { 'process.env.NODE_ENV': '"production"' },
    nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
    logLevel: 'warning',
  });
  fs.writeFileSync(
    path.join(outDir, 'index.html'),
    '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Robocopy Backup Manager</title><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>'
  );
}

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-e2e-'));
  const SRC = path.join(work, 'src');
  fs.mkdirSync(SRC);
  fs.writeFileSync(path.join(SRC, 'a.txt'), 'x'.repeat(2048));
  const dst = (name) => path.join(work, name);
  const DEST_LONG_A = dst('dst-__long__-a');
  const DEST_LONG_B = dst('dst-__long__-b');
  const DEST_OK = dst('dst-ok');

  await bundleFrontend(work);
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
  const pageServer = http.createServer((req, res) => {
    const file = path.join(work, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => pageServer.listen(5173, r));
  const { server: apiServer, mode } = await startApi(3001);
  console.log(`API: ${mode}\n`);

  const { chromium } = requireFrom('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  const errors = [];
  let historyRequests = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => r.url().includes('/api/backup/history') && (historyRequests += 1));

  const T = (id) => page.getByTestId(id);
  const items = () => T('list-execution-history').getByTestId('item-history-job');
  const statuses = async () => items().evaluateAll((els) => els.map((e) => e.dataset.status));
  const consoleJobId = async () => T('panel-execution-logs').getAttribute('data-job-id');
  const consoleStatus = async () => T('panel-execution-logs').getAttribute('data-job-status');
  const waitConsole = (status, timeout = 12000) => page.waitForFunction((s) => document.querySelector('[data-testid=panel-execution-logs]').dataset.jobStatus === s, status, { timeout });

  async function simulate(destination) {
    await T('input-source-path').fill(SRC);
    await T('input-dest-path').fill(destination);
    await T('btn-simulate-backup').click();
    await T('summary-command-preview').waitFor();
    await waitUntil(async () => (await T('summary-command-preview').innerText()).includes(destination), { label: 'prévia da nova simulação' });
  }

  try {
    /* 1) carga inicial */
    await page.goto('http://localhost:5173/');
    await page.waitForFunction(() => document.querySelector('[data-testid=api-status-indicator]').dataset.status === 'online');
    await T('history-empty').waitFor();
    check('histórico consultado ao carregar a tela (1 chamada)', historyRequests === 1, `${historyRequests} chamada(s)`);
    check('histórico vazio no início', (await items().count()) === 0);
    check('Parar desabilitado sem job', await T('btn-stop-backup').isDisabled());

    /* 2) inicia job 1 (longo) */
    await simulate(DEST_LONG_A);
    await T('btn-confirm-run').click();
    await waitConsole('running');
    const job1 = await consoleJobId();
    check('job 1 em execução; botão Parar habilitado', await T('btn-stop-backup').isEnabled());
    check('histórico mostra o job em execução', await waitUntil(async () => (await statuses()).join() === 'running', { label: 'histórico running' }));
    check('confirmar desabilitado durante a execução', await T('btn-confirm-run').isDisabled());
    await waitUntil(async () => (await T('panel-execution-logs').innerText()).includes('arquivo_1.txt'), { label: 'log do job' });

    /* 3) cancelamento pela interface */
    await T('btn-stop-backup').click();
    await waitConsole('cancelled');
    check('badge "Cancelado"', (await T('badge-job-status').innerText()).includes('Cancelado'));
    check('Parar desabilitado após cancelar', await T('btn-stop-backup').isDisabled());
    check('mensagem de cancelamento no console', (await T('panel-execution-logs').innerText()).includes('cancelada pelo usuário'));
    check('sem badge de exit code em job cancelado', (await T('badge-exit-code').count()) === 0);
    await waitUntil(async () => (await statuses()).join() === 'cancelled', { label: 'histórico cancelled' });
    check('histórico atualizado após cancelar', true);
    const hist1 = items().first();
    check('item: status e exit code "—"', (await hist1.getByTestId('history-status').innerText()).includes('Cancelado') && (await hist1.getByTestId('history-exit-code').innerText()).includes('—'));

    /* 4) lock liberado: mesmo destino roda de novo (sem 409) */
    await waitUntil(async () => T('btn-confirm-run').isEnabled(), { label: 'confirmar habilitado' });
    await T('btn-confirm-run').click();
    await waitConsole('running');
    const job2 = await consoleJobId();
    check('novo job no MESMO destino iniciou (lock liberado)', job2 !== job1 && (await T('error-run').count()) === 0);
    const dup = await api('POST', '/api/backup/run', { source: SRC, destination: DEST_LONG_A, options: {} });
    check('API: 409 enquanto o job 2 roda no destino', dup.status === 409 && dup.json.code === 'JOB_ALREADY_RUNNING' && dup.json.error === 'Conflito', JSON.stringify(dup.json));
    await waitUntil(async () => (await statuses()).join() === 'running,cancelled', { label: 'histórico com 2 jobs' });
    await T('btn-stop-backup').click();
    await waitConsole('cancelled');
    await waitUntil(async () => (await statuses()).join() === 'cancelled,cancelled', { label: 'histórico cancelled x2' });
    check('histórico com 2 jobs cancelados', true);

    /* 5) job normal que termina sozinho */
    await simulate(DEST_OK);
    await waitUntil(async () => T('btn-confirm-run').isEnabled(), { label: 'confirmar habilitado' });
    await T('btn-confirm-run').click();
    await waitConsole('completed', 15000);
    const job3 = await consoleJobId();
    check('job concluído: badge "Concluído" e Exit Code 1', (await T('badge-job-status').innerText()).includes('Concluído') && (await T('badge-exit-code').innerText()).trim() === 'Exit Code 1');
    await waitUntil(async () => (await statuses()).join() === 'completed,cancelled,cancelled', { label: 'histórico atualizado ao finalizar' });
    check('histórico: ordem do mais recente para o mais antigo', true);
    const ids = await items().evaluateAll((els) => els.map((e) => e.dataset.jobId));
    check('histórico: ids corretos', ids.join() === [job3, job2, job1].join());
    const top = items().first();
    check('item exibe origem, destino, data/hora, status e exit code',
      (await top.getByTestId('history-source').innerText()) === SRC &&
      (await top.getByTestId('history-destination').innerText()) === DEST_OK &&
      /\d{2}\/\d{2}\/\d{2,4}/.test(await top.getByTestId('history-datetime').innerText()) &&
      (await top.getByTestId('history-status').innerText()).includes('Concluído') &&
      (await top.getByTestId('history-exit-code').innerText()).includes('Exit Code 1'));
    check('Parar desabilitado com job concluído', await T('btn-stop-backup').isDisabled());

    /* 6) Ver logs */
    await items().nth(2).getByTestId('btn-view-history-logs').click();
    await waitConsole('cancelled');
    check('Ver logs (job 1): console mostra o job cancelado', (await consoleJobId()) === job1 && (await T('panel-execution-logs').innerText()).includes('cancelada pelo usuário'));
    check('Parar desabilitado ao ver job finalizado', await T('btn-stop-backup').isDisabled());
    await items().nth(0).getByTestId('btn-view-history-logs').click();
    await waitConsole('completed');
    check('Ver logs (job 3): console mostra o job concluído', (await consoleJobId()) === job3 && (await T('panel-execution-logs').innerText()).includes('Robust File Copy'));
    check('console do job 3 tem exit code', (await T('badge-exit-code').innerText()).includes('Exit Code 1'));

    /* 7) job em execução + ver logs de outro + cancelamento externo (API) atualiza o histórico */
    await simulate(DEST_LONG_B);
    await waitUntil(async () => T('btn-confirm-run').isEnabled(), { label: 'confirmar habilitado' });
    await T('btn-confirm-run').click();
    await waitConsole('running');
    const job4 = await consoleJobId();
    await waitUntil(async () => (await statuses())[0] === 'running', { label: 'job 4 no histórico' });
    await items().nth(1).getByTestId('btn-view-history-logs').click(); // job 3 (concluído)
    await waitConsole('completed');
    check('vendo outro job: confirmar continua bloqueado (há job rodando)', await T('btn-confirm-run').isDisabled());
    const ext = await api('POST', `/api/backup/stop/${job4}`);
    check('API: stop do job 4 → 200 cancelled', ext.status === 200 && ext.json.status === 'cancelled');
    await waitUntil(async () => (await statuses())[0] === 'cancelled', { timeout: 10000, label: 'histórico atualizado (polling)' });
    check('histórico atualiza sozinho quando um job fora do console termina', true);
    await waitUntil(async () => T('btn-confirm-run').isEnabled(), { label: 'confirmar liberado' });
    check('confirmar liberado após o término', true);

    /* 8) contrato da API */
    const hist = await api('GET', '/api/backup/history');
    const first = hist.json[0];
    check('GET /history: array, mais recente primeiro', Array.isArray(hist.json) && hist.json.length === 4 && first.jobId === job4);
    check('GET /history: campos exigidos', ['jobId', 'source', 'destination', 'mirror', 'status', 'exitCode', 'startedAt', 'finishedAt', 'command', 'stats'].every((k) => k in first));
    const s409 = await api('POST', `/api/backup/stop/${job3}`);
    const s404 = await api('POST', '/api/backup/stop/nao-existe');
    check('stop em job finalizado → 409', s409.status === 409 && s409.json.code === 'JOB_NOT_RUNNING');
    check('stop em jobId inexistente → 404', s404.status === 404);
    check('sem erros no console do navegador', errors.length === 0, errors.join(' | '));
  } catch (err) {
    failures += 1;
    console.log(`FAIL  exceção no teste → ${err.message}`);
  } finally {
    // não deixa processos longos para trás
    const h = await api('GET', '/api/backup/history').catch(() => null);
    for (const j of (h && h.json) || []) if (j.status === 'running') await api('POST', `/api/backup/stop/${j.jobId}`);
    await browser.close();
    pageServer.close();
    apiServer.close();
    apiServer.closeAllConnections?.();
    fs.rmSync(work, { recursive: true, force: true });
  }

  console.log(failures ? `\n${failures} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
  process.exit(failures ? 1 : 0);
})();
