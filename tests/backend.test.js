'use strict';

// Testes do backend com um "robocopy" falso (tests/fake-bin) — requer sistema POSIX.
// Execução: npm test
process.env.STOP_TIMEOUT_MS = '600';
process.env.PATH = `${require("path").join(__dirname, "fake-bin")}${require("path").delimiter}${process.env.PATH}`;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const controller = require('../src/controllers/backup.controller');
const service = require('../src/services/robocopy.service');

const skip = process.platform === 'win32' ? 'o robocopy falso só funciona em sistemas POSIX' : false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'robotest-'));
const source = path.join(base, 'src');
fs.mkdirSync(source);
fs.writeFileSync(path.join(source, 'a.txt'), 'conteúdo');
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

let seq = 0;
const dest = (tag = '') => path.join(base, `dst${++seq}${tag}`);

/** Chama um handler do controller com req/res simulados. */
function call(handler, req) {
  return new Promise((resolve) => {
    const res = {
      status(code) {
        this.code = code;
        return this;
      },
      json(body) {
        resolve({ code: this.code || 200, body });
      },
    };
    handler(req, res, (err) => resolve({ code: err.status || 500, error: err }));
  });
}

const run = (destination, options = {}) => call(controller.run, { body: { source, destination, options } });
const status = (jobId) => call(controller.status, { params: { jobId }, query: {} });
const stop = (jobId) => call(controller.stop, { params: { jobId } });
const history = (query = {}) => call(controller.history, { query });

async function waitFinished(jobId, timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const { body } = await status(jobId);
    if (body.status !== 'running') return body;
    await sleep(80);
  }
  throw new Error('timeout aguardando o job finalizar');
}

async function waitFirstLog(jobId) {
  for (let i = 0; i < 60; i += 1) {
    const { body } = await status(jobId);
    if (body.logs.stdoutLines >= 2) return body;
    await sleep(50);
  }
  throw new Error('o job não produziu logs');
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('run retorna jobId imediatamente e o job termina como completed (exit 1)', { skip }, async () => {
  const t0 = Date.now();
  const r = await run(dest());
  assert.equal(r.code, 202);
  assert.ok(Date.now() - t0 < 500, 'run deve responder sem esperar o processo');
  assert.equal(r.body.status, 'running');
  assert.ok(!r.body.command.includes('/L'));

  const final = await waitFinished(r.body.jobId);
  assert.equal(final.status, 'completed');
  assert.equal(final.exitCode, 1);
  assert.equal(final.summary.files.copied, 4);
});

test('stop: cancela o processo, registra o log e marca cancelled', { skip }, async () => {
  const d = dest('__long__');
  const r = await run(d);
  const running = await waitFirstLog(r.body.jobId);
  assert.equal(running.status, 'running');
  assert.ok(isAlive(running.pid), 'processo deve estar vivo antes do stop');

  const s = await stop(r.body.jobId);
  assert.equal(s.code, 200);
  assert.equal(s.body.status, 'cancelled');
  assert.equal(s.body.exitCode, null);
  assert.equal(s.body.exitCodeInfo.status, 'cancelled');
  assert.ok(s.body.finishedAt);
  assert.ok(s.body.logs.stdout.some((l) => l.includes('cancelada pelo usuário')), 'mensagem de cancelamento no log');

  await sleep(200);
  assert.equal(isAlive(running.pid), false, 'processo filho deve ter sido encerrado');

  // o evento "close" do processo não pode sobrescrever o estado cancelled
  const after = (await status(r.body.jobId)).body;
  assert.equal(after.status, 'cancelled');
  assert.equal(after.error, null);
});

test('lock de destino: 409 enquanto roda; liberado após o stop', { skip }, async () => {
  const d = dest('__long__');
  const a = await run(d);
  assert.equal(a.code, 202);
  await waitFirstLog(a.body.jobId);

  const dup = await run(d);
  assert.equal(dup.code, 409);
  assert.equal(dup.error.code, 'JOB_ALREADY_RUNNING');
  assert.equal(dup.error.details.jobId, a.body.jobId);

  const s = await stop(a.body.jobId);
  assert.equal(s.body.status, 'cancelled');

  const again = await run(d); // mesmo destino: não pode mais dar 409
  assert.equal(again.code, 202, 'destino deve estar liberado após o stop');
  assert.notEqual(again.body.jobId, a.body.jobId);
  await waitFirstLog(again.body.jobId);
  await stop(again.body.jobId);
});

test('stop: 404 para jobId inexistente e 409 para job já finalizado/cancelado', { skip }, async () => {
  assert.equal((await stop('nao-existe')).code, 404);

  const done = await run(dest());
  await waitFinished(done.body.jobId);
  const s1 = await stop(done.body.jobId);
  assert.equal(s1.code, 409);
  assert.equal(s1.error.code, 'JOB_NOT_RUNNING');
  assert.equal(s1.error.details.status, 'completed');

  const long = await run(dest('__long__'));
  await waitFirstLog(long.body.jobId);
  assert.equal((await stop(long.body.jobId)).code, 200);
  assert.equal((await stop(long.body.jobId)).code, 409, 'parar de novo um job cancelado → 409');
});

test('stop: chamadas simultâneas compartilham a mesma operação', { skip }, async () => {
  const r = await run(dest('__long__'));
  await waitFirstLog(r.body.jobId);
  const [a, b] = await Promise.all([stop(r.body.jobId), stop(r.body.jobId)]);
  assert.equal(a.code, 200);
  assert.equal(b.code, 200);
  assert.equal(a.body.status, 'cancelled');
  const lines = (await status(r.body.jobId)).body.logs.stdout.filter((l) => l.includes('cancelada pelo usuário'));
  assert.equal(lines.length, 1, 'a mensagem de cancelamento é registrada uma única vez');
});

test('stop: processo que ignora SIGTERM é cancelado após o prazo (SIGKILL)', { skip }, async () => {
  const d = dest('__trap__');
  const r = await run(d);
  await waitFirstLog(r.body.jobId);

  const t0 = Date.now();
  const s = await stop(r.body.jobId);
  const elapsed = Date.now() - t0;
  assert.equal(s.body.status, 'cancelled');
  assert.ok(elapsed >= 500 && elapsed < 3000, `esperava ~600 ms, levou ${elapsed} ms`);
  assert.ok(s.body.logs.stdout.some((l) => l.includes('prazo')));

  const again = await run(d);
  assert.equal(again.code, 202, 'destino liberado após cancelamento por prazo');
  await stop(again.body.jobId);
});

test('history: ordem do mais recente para o mais antigo, campos e limit', { skip }, async () => {
  const dMirror = dest();
  const a = await run(dMirror, { mirror: true });
  await waitFinished(a.body.jobId);
  await sleep(15);
  const b = await run(dest('__long__'));
  await waitFirstLog(b.body.jobId);
  await stop(b.body.jobId);
  await sleep(15);
  const c = await run(dest('__dx5__'));
  await waitFinished(c.body.jobId);
  await sleep(15);
  const d = await run(dest('__long__'));
  await waitFirstLog(d.body.jobId);

  const h = await history();
  assert.equal(h.code, 200);
  assert.ok(Array.isArray(h.body));

  const mine = h.body.filter((i) => [a, b, c, d].some((x) => x.body.jobId === i.jobId));
  assert.deepEqual(mine.map((i) => i.jobId), [d, c, b, a].map((x) => x.body.jobId), 'mais recente primeiro');

  const byId = Object.fromEntries(mine.map((i) => [i.jobId, i]));
  const item = byId[a.body.jobId];
  for (const key of ['jobId', 'source', 'destination', 'mirror', 'status', 'exitCode', 'startedAt', 'finishedAt', 'command', 'stats']) {
    assert.ok(key in item, `campo ausente: ${key}`);
  }
  assert.equal(item.mirror, true);
  assert.equal(item.status, 'completed');
  assert.equal(item.exitCode, 1);
  assert.equal(item.stats.files.total, 10);
  assert.ok(item.command.includes('/MIR'));

  assert.equal(byId[b.body.jobId].status, 'cancelled');
  assert.equal(byId[b.body.jobId].exitCode, null);
  assert.equal(byId[c.body.jobId].status, 'completed_with_warnings');
  assert.equal(byId[c.body.jobId].exitCode, 5);
  assert.equal(byId[d.body.jobId].status, 'running');
  assert.equal(byId[d.body.jobId].finishedAt, null);
  assert.equal(byId[d.body.jobId].mirror, false);

  const limited = await history({ limit: '2' });
  assert.equal(limited.body.length, 2);
  assert.equal(limited.body[0].jobId, d.body.jobId);

  await stop(d.body.jobId);
  const hAfter = (await history()).body.find((i) => i.jobId === d.body.jobId);
  assert.equal(hAfter.status, 'cancelled', 'histórico reflete o cancelamento');
});
