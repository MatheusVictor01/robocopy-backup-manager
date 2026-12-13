'use strict';

/**
 * Sobe a API em `port` para os testes e2e.
 *  - Se as dependências do projeto estiverem instaladas (npm install), usa o servidor Express real.
 *  - Caso contrário usa um adaptador mínimo que roteia para os MESMOS controllers/services.
 */
const http = require('http');

const ERROR_LABELS = { 400: 'Requisição inválida', 404: 'Não encontrado', 409: 'Conflito' };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,HEAD,OPTIONS',
};

function startShim(port) {
  const controller = require('../../src/controllers/backup.controller');
  const routes = [
    ['POST', /^\/api\/backup\/simulate$/, controller.simulate, []],
    ['POST', /^\/api\/backup\/run$/, controller.run, []],
    ['POST', /^\/api\/backup\/stop\/([^/]+)$/, controller.stop, ['jobId']],
    ['GET', /^\/api\/backup\/status\/([^/]+)$/, controller.status, ['jobId']],
    ['GET', /^\/api\/backup\/history$/, controller.history, []],
  ];

  const send = (res, code, body) => {
    res.writeHead(code, { ...CORS, 'Content-Type': 'application/json' });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'OPTIONS') return send(res, 204);
    if (url.pathname === '/api-docs.json') return send(res, 200, req.method === 'HEAD' ? undefined : {});

    for (const [method, regex, handler, names] of routes) {
      const match = regex.exec(url.pathname);
      if (req.method !== method || !match) continue;

      let raw = '';
      for await (const chunk of req) raw += chunk;
      const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(match[i + 1])]));
      const query = Object.fromEntries(url.searchParams);
      const fakeReq = { params, query, body: raw ? JSON.parse(raw) : {} };

      let code = 200;
      const fakeRes = {
        status(c) {
          code = c;
          return fakeRes;
        },
        json(body) {
          send(res, code, body);
        },
      };
      const next = (err) => {
        const status = err.status || err.statusCode || 500;
        const payload = { error: ERROR_LABELS[status] || 'Erro interno', message: err.message };
        if (err.code) payload.code = err.code;
        if (err.details) payload.details = err.details;
        send(res, status, payload);
      };
      return handler(fakeReq, fakeRes, next);
    }
    send(res, 404, { error: 'Rota não encontrada' });
  });

  return new Promise((resolve) => server.listen(port, () => resolve({ server, mode: 'adaptador (sem express instalado)' })));
}

async function startApi(port) {
  let app = null;
  try {
    app = require('../../src/server'); // exige express, cors, swagger-*
  } catch {
    app = null;
  }
  if (app) {
    return new Promise((resolve) => {
      const server = app.listen(port, () => resolve({ server, mode: 'servidor Express real' }));
    });
  }
  return startShim(port);
}

module.exports = { startApi };
