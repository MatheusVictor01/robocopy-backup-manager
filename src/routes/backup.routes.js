'use strict';

const { Router } = require('express');
const controller = require('../controllers/backup.controller');

const router = Router();

/**
 * @openapi
 * /api/backup/simulate:
 *   post:
 *     tags: [Backup]
 *     summary: Simular backup (dry-run /L)
 *     description: Valida os caminhos, calcula volume/tempo e executa o Robocopy com /L sem copiar ou apagar arquivos.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/BackupRequest'
 *           example:
 *             source: 'C:\Dados\Projetos'
 *             destination: 'D:\Backup\Projetos'
 *             options:
 *               mirror: false
 *               restartable: true
 *               threads: 8
 *               retries: 3
 *               waitSeconds: 5
 *               excludeDirs: ['node_modules', '.git']
 *     responses:
 *       200:
 *         description: Sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SimulateResponse'
 *       400:
 *         description: Dados inválidos
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       500:
 *         description: Falha ao executar o Robocopy
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/simulate', controller.simulate);

/**
 * @openapi
 * /api/backup/run:
 *   post:
 *     tags: [Backup]
 *     summary: Iniciar execução de backup
 *     description: Dispara o Robocopy em segundo plano e retorna o jobId. Permite apenas 1 job ativo por destino.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/BackupRequest'
 *           example:
 *             source: 'C:\Dados\Projetos'
 *             destination: 'D:\Backup\Projetos'
 *             options:
 *               mirror: false
 *               restartable: true
 *               threads: 8
 *               retries: 3
 *               waitSeconds: 5
 *               excludeDirs: ['node_modules', '.git']
 *     responses:
 *       202:
 *         description: Job iniciado
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/RunResponse'
 *       400:
 *         description: Dados inválidos
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       409:
 *         description: Já existe um backup em execução para este destino
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/run', controller.run);

/**
 * @openapi
 * /api/backup/status/{jobId}:
 *   get:
 *     tags: [Backup]
 *     summary: Consultar status e logs do job
 *     description: Retorna estado atual, resumo de arquivos, Exit Code traduzido e últimas linhas de log.
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Identificador do job retornado em /run.
 *       - in: query
 *         name: tail
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 1000
 *           default: 50
 *         description: Quantidade de linhas finais de log.
 *     responses:
 *       200:
 *         description: Sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/JobStatus'
 *       404:
 *         description: Job não encontrado
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.get('/status/:jobId', controller.status);

/**
 * @openapi
 * /api/backup/stop/{jobId}:
 *   post:
 *     tags: [Backup]
 *     summary: Cancelar backup em execução
 *     description: Encerra o processo do Robocopy, marca como cancelled e libera a pasta de destino.
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         description: Identificador do job em execução.
 *     responses:
 *       200:
 *         description: Sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/JobStatus'
 *       404:
 *         description: Job não encontrado
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       409:
 *         description: O job já foi finalizado
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 */
router.post('/stop/:jobId', controller.stop);

/**
 * @openapi
 * /api/backup/history:
 *   get:
 *     tags: [Backup]
 *     summary: Listar histórico de execuções
 *     description: Lista execuções recentes em memória, da mais recente para a mais antiga.
 *     parameters:
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 200
 *           default: 50
 *         description: Quantidade máxima de registros.
 *     responses:
 *       200:
 *         description: Sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/HistoryItem'
 */
router.get('/history', controller.history);

module.exports = router;