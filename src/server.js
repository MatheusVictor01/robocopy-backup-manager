'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');

const swaggerSpec = require('./config/swagger');
const backupRoutes = require('./routes/backup.routes');

const PORT = process.env.PORT || 3001;

const app = express();

app.use(cors());
app.use(express.json());

// Documentação (Swagger UI) e especificação OpenAPI para importar no Postman
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Rotas da API
app.use('/api/backup', backupRoutes);

// Interface web (opcional): se `frontend/dist` existir (npm run build), é servida na raiz
const uiDist = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(uiDist)) {
  app.use(express.static(uiDist));
}

// 404
app.use((req, res) => {
  res.status(404).json({ error: 'Rota não encontrada', path: req.originalUrl });
});

// Tratamento de erros (inclui JSON inválido no body)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  const labels = { 400: 'Requisição inválida', 404: 'Não encontrado', 409: 'Conflito' };
  const payload = {
    error: labels[status] || 'Erro interno',
    message: err.message,
  };
  if (err.code) payload.code = err.code;
  if (err.details) payload.details = err.details;
  res.status(status).json(payload);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
    console.log(`Swagger UI:  http://localhost:${PORT}/api-docs`);
    console.log(`OpenAPI JSON: http://localhost:${PORT}/api-docs.json`);
  });
}

module.exports = app;
