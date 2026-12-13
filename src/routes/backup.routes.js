'use strict';

const { Router } = require('express');
const controller = require('../controllers/backup.controller');

const router = Router();

/**
 * @openapi
 * /api/backup/simulate:
 *   post:
 *     tags: [Backup]
 *     summary: Simula um backup (Dry-run /L)
 *     description: |
 *       Valida origem e destino, calcula quantidade de arquivos, tamanho em GB e tempo estimado, e executa
 *       o Robocopy com a flag `/L` (**não copia, move ou apaga nenhum arquivo**).
 *
 *       **Pré-requisitos:**
 *       - A pasta de origem deve existir e estar acessível pelo servidor.
 *       - Origem e destino não podem ser idênticos.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/BackupRequest'
 *           examples:
 *             simulacaoPadrao:
 *               summary: Simulação padrão (sem exclusões)
 *               value:
 *                 source: 'C:\Dados\Projetos'
 *                 destination: 'D:\Backup\Projetos'
 *                 options:
 *                   mirror: false
 *                   restartable: true
 *                   threads: 8
 *                   retries: 3
 *                   waitSeconds: 5
 *                   excludeDirs: []
 *             espelhoComExclusoes:
 *               summary: Espelho (/MIR) com pastas ignoradas (/XD)
 *               value:
 *                 source: 'C:\Dados'
 *                 destination: '\\srv-backup\share\Dados'
 *                 options:
 *                   mirror: true
 *                   restartable: true
 *                   threads: 16
 *                   retries: 2
 *                   waitSeconds: 5
 *                   excludeDirs: ['node_modules', '.git', 'C:\Dados\Temp']
 *     responses:
 *       200:
 *         description: Simulação concluída com sucesso.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SimulateResponse'
 *             example:
 *               totalFiles: 5778
 *               totalSizeGB: 0.102
 *               estimatedSeconds: 5
 *               commandPreview: 'robocopy "C:\Dados\Projetos" "D:\Backup\Projetos" /E /Z /MT:8 /R:3 /W:5 /L /NP /BYTES'
 *               dryRunLog: ['...']
 *               dryRunLogTruncated: false
 *               exitCode: 1
 *       400:
 *         description: Parâmetros inválidos (caminho ausente, origem inexistente ou opções fora do intervalo).
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *             example:
 *               error: 'Requisição inválida'
 *               message: 'Origem e destino não podem ser iguais.'
 *       500:
 *         description: Falha ao executar o Robocopy (não encontrado, timeout ou exit code >= 8).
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
 *     summary: Inicia a execução real de um backup
 *     description: |
 *       Dispara o Robocopy em segundo plano (sem `/L`) e retorna imediatamente o `jobId` e o comando executado.
 *
 *       **Regras importantes:**
 *       - Quando `options.mirror` for `true`, aplica `/MIR` (**exclui no destino** arquivos que não existem na origem).
 *       - Apenas **um job por destino** pode rodar por vez (retorna `409 Conflict` se houver outro `running`).
 *       - Acompanhe o progresso e logs via `GET /api/backup/status/{jobId}`.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/BackupRequest'
 *           examples:
 *             execucaoPadrao:
 *               summary: Execução padrão (/E)
 *               value:
 *                 source: 'C:\Dados\Projetos'
 *                 destination: 'D:\Backup\Projetos'
 *                 options:
 *                   mirror: false
 *                   restartable: true
 *                   threads: 8
 *                   retries: 3
 *                   waitSeconds: 5
 *                   excludeDirs: ['node_modules', '.git']
 *     responses:
 *       202:
 *         description: Backup iniciado em segundo plano.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/RunResponse'
 *             example:
 *               jobId: '1a38cca2-9f4e-4b22-a811-2c12f30011aa'
 *               status: 'running'
 *               command: 'robocopy "C:\Dados\Projetos" "D:\Backup\Projetos" /E /Z /MT:8 /R:3 /W:5 /XD node_modules .git /NP /BYTES'
 *               startedAt: '2026-12-13T17:10:00.000Z'
 *       400:
 *         description: Parâmetros inválidos.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       409:
 *         description: Já existe um backup em execução para a mesma pasta de destino.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *             example:
 *               error: 'Conflito'
 *               message: 'Já existe um backup em execução para este destino.'
 */
router.post('/run', controller.run);

/**
 * @openapi
 * /api/backup/status/{jobId}:
 *   get:
 *     tags: [Backup]
 *     summary: Consulta o status e logs de um job
 *     description: |
 *       Retorna o estado atual, resumo de arquivos, Exit Code traduzido (`exitCodeInfo`) e últimas linhas de log (`stdout`/`stderr`).
 *
 *       **Mapeamento de status:**
 *       - `0` → `no_changes` | `1–3` → `completed` | `4–7` → `completed_with_warnings` | `>= 8` → `failed`
 *       - Cancelado manualmente → `cancelled` (`exitCode: null`)
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         example: '1a38cca2-9f4e-4b22-a811-2c12f30011aa'
 *         description: Identificador único do job retornado por `POST /api/backup/run`.
 *       - in: query
 *         name: tail
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 1000
 *           default: 50
 *         description: Quantidade de linhas finais de log a retornar por stream.
 *     responses:
 *       200:
 *         description: Estado atual ou final do job.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/JobStatus'
 *       404:
 *         description: Job não encontrado na memória do servidor.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *             example:
 *               error: 'Não encontrado'
 *               message: 'Job não encontrado.'
 */
router.get('/status/:jobId', controller.status);

/**
 * @openapi
 * /api/backup/stop/{jobId}:
 *   post:
 *     tags: [Backup]
 *     summary: Cancela um backup em execução
 *     description: |
 *       Encerra o processo do Robocopy (`child.kill()`), marca o job como `cancelled` (`exitCode: null`),
 *       registra o cancelamento no log e libera o lock da pasta de destino imediatamente após o término do processo.
 *
 *       **Observação:** arquivos já copiados permanecem no destino.
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *         example: '1a38cca2-9f4e-4b22-a811-2c12f30011aa'
 *         description: Identificador do job em execução.
 *     responses:
 *       200:
 *         description: Job cancelado com sucesso.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/JobStatus'
 *       404:
 *         description: Job não encontrado.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       409:
 *         description: O job já foi finalizado (`completed`, `failed`, `cancelled`, etc.).
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *             example:
 *               error: 'Conflito'
 *               message: 'Este job já foi finalizado.'
 */
router.post('/stop/:jobId', controller.stop);

/**
 * @openapi
 * /api/backup/history:
 *   get:
 *     tags: [Backup]
 *     summary: Lista o histórico de execuções recentes
 *     description: |
 *       Retorna as execuções armazenadas em memória, ordenadas da mais recente para a mais antiga.
 *       Para ver as linhas completas de log de um item, consulte `GET /api/backup/status/{jobId}`.
 *     parameters:
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 200
 *           default: 50
 *         description: Quantidade máxima de execuções retornadas.
 *     responses:
 *       200:
 *         description: Lista de execuções retornada com sucesso.
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/HistoryItem'
 */
router.get('/history', controller.history);

module.exports = router;