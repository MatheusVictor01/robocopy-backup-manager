'use strict';

const path = require('path');
const swaggerJsdoc = require('swagger-jsdoc');

const PORT = process.env.PORT || 3001;

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Robocopy Backup Manager API',
      version: '1.0.0',
      description:
        'API REST para simulação (`/L`), execução em segundo plano, cancelamento e histórico de backups via **Robocopy** no Windows Server 2016.\n\n' +
        '### Fluxo recomendado\n' +
        '1. **Simular (`POST /api/backup/simulate`):** valida caminhos, calcula volume/tempo e roda dry-run (`/L`).\n' +
        '2. **Executar (`POST /api/backup/run`):** dispara o backup real e retorna o `jobId`.\n' +
        '3. **Acompanhar (`GET /api/backup/status/{jobId}`):** consulta progresso, logs e Exit Code traduzido.\n' +
        '4. **Cancelar (`POST /api/backup/stop/{jobId}`):** encerra o processo em execução e libera o destino.',
    },
    servers: [{ url: `http://localhost:${PORT}`, description: 'Servidor local' }],
    tags: [{ name: 'Backup', description: 'Operações de backup via Robocopy' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Informe o token JWT no formato: Bearer <token>',
        },
      },
      schemas: {
        BackupOptions: {
          type: 'object',
          description: 'Opções do Robocopy. Todas são opcionais.',
          properties: {
            mirror: {
              type: 'boolean',
              default: false,
              description: 'Espelha a origem no destino (/MIR). Atenção: remove do destino o que não existe na origem.',
            },
            restartable: {
              type: 'boolean',
              default: true,
              description: 'Modo reiniciável (/Z).',
            },
            threads: {
              type: 'integer',
              minimum: 1,
              maximum: 128,
              default: 8,
              description: 'Número de threads para cópia multithread (/MT:n).',
            },
            retries: {
              type: 'integer',
              minimum: 0,
              default: 3,
              description: 'Tentativas em caso de falha (/R:n).',
            },
            waitSeconds: {
              type: 'integer',
              minimum: 0,
              default: 5,
              description: 'Segundos de espera entre tentativas (/W:n).',
            },
            excludeDirs: {
              type: 'array',
              items: { type: 'string' },
              default: [],
              description: 'Diretórios a excluir (/XD).',
              example: ['C:\\Dados\\Temp', 'node_modules'],
            },
          },
        },
        BackupRequest: {
          type: 'object',
          required: ['source', 'destination'],
          properties: {
            source: {
              type: 'string',
              description: 'Caminho de origem (local ou UNC).',
              example: 'C:\\Dados',
            },
            destination: {
              type: 'string',
              description: 'Caminho de destino (local ou UNC).',
              example: '\\\\srv-backup\\share\\Dados',
            },
            options: { $ref: '#/components/schemas/BackupOptions' },
          },
        },
        SimulateResponse: {
          type: 'object',
          properties: {
            totalFiles: { type: 'integer', example: 1280, description: 'Total de arquivos em source (ignorando excludeDirs).' },
            totalSizeGB: { type: 'number', example: 0.684, description: 'Tamanho total em GB (base 1024³).' },
            estimatedSeconds: {
              type: 'integer',
              example: 12,
              description: 'Estimativa grosseira de duração (vazão e custo por arquivo configuráveis por variável de ambiente).',
            },
            commandPreview: {
              type: 'string',
              description: 'Comando executado em modo dry-run (/L). Apenas para exibição.',
              example: 'robocopy "C:\\Dados" "D:\\Backup\\Dados" /E /Z /MT:8 /R:3 /W:5 /L /NP /BYTES /XD "C:\\Dados\\Temp"',
            },
            dryRunLog: {
              type: 'array',
              items: { type: 'string' },
              description: 'Saída do Robocopy /L, uma linha por item.',
            },
            dryRunLogTruncated: { type: 'boolean', example: false },
            exitCode: { type: 'integer', example: 1, description: 'Exit code do Robocopy (0–7 = sucesso).' },
            totalBytes: { type: 'integer', example: 734003200 },
            totalDirs: { type: 'integer', example: 42 },
            skipped: {
              type: 'object',
              description: 'O que a varredura não contabilizou.',
              properties: {
                excludedDirs: { type: 'integer', example: 2 },
                symlinks: { type: 'integer', example: 0 },
                unreadable: { type: 'integer', example: 0 },
                unreadablePaths: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
        RunResponse: {
          type: 'object',
          properties: {
            jobId: { type: 'string', format: 'uuid', example: '3f1c2b9e-7d4a-4c1e-9a0b-5e6f7a8b9c0d' },
            status: { type: 'string', enum: ['running'], example: 'running' },
            command: {
              type: 'string',
              description: 'Comando Robocopy montado (sem /L).',
              example: 'robocopy "C:\\Dados" "D:\\Backup\\Dados" /E /Z /MT:8 /R:3 /W:5 /NP /BYTES',
            },
            startedAt: { type: 'string', format: 'date-time' },
          },
        },
        ExitCodeInfo: {
          type: 'object',
          properties: {
            code: { type: 'integer', nullable: true, example: 1 },
            status: { type: 'string', enum: ['no_changes', 'completed', 'completed_with_warnings', 'failed', 'cancelled'] },
            message: { type: 'string', example: 'Sucesso: cópia/sincronização concluída.' },
            flags: {
              type: 'array',
              items: { type: 'string' },
              description: 'Significado de cada bit ligado no exit code (1, 2, 4, 8, 16).',
            },
          },
        },
        SummaryRow: {
          type: 'object',
          properties: {
            total: { type: 'integer' },
            copied: { type: 'integer' },
            skipped: { type: 'integer' },
            mismatch: { type: 'integer' },
            failed: { type: 'integer' },
            extras: { type: 'integer' },
          },
        },
        JobStatus: {
          type: 'object',
          properties: {
            jobId: { type: 'string', format: 'uuid' },
            status: {
              type: 'string',
              enum: ['running', 'no_changes', 'completed', 'completed_with_warnings', 'failed', 'cancelled'],
              example: 'completed',
            },
            command: { type: 'string' },
            source: { type: 'string' },
            destination: { type: 'string' },
            options: { $ref: '#/components/schemas/BackupOptions' },
            pid: { type: 'integer', nullable: true },
            startedAt: { type: 'string', format: 'date-time' },
            finishedAt: { type: 'string', format: 'date-time', nullable: true },
            durationSeconds: { type: 'integer', example: 42 },
            exitCode: { type: 'integer', nullable: true, example: 1 },
            exitCodeInfo: { allOf: [{ $ref: '#/components/schemas/ExitCodeInfo' }], nullable: true },
            summary: {
              type: 'object',
              nullable: true,
              description: 'Tabela de resumo do Robocopy (melhor esforço; só após o término).',
              properties: {
                dirs: { $ref: '#/components/schemas/SummaryRow' },
                files: { $ref: '#/components/schemas/SummaryRow' },
                bytes: { $ref: '#/components/schemas/SummaryRow' },
              },
            },
            error: {
              type: 'object',
              nullable: true,
              description: 'Falha ao iniciar/encerrar o processo (ex.: Robocopy não encontrado).',
              properties: { code: { type: 'string' }, message: { type: 'string' } },
            },
            logs: {
              type: 'object',
              properties: {
                tail: { type: 'integer', example: 50 },
                stdout: { type: 'array', items: { type: 'string' } },
                stderr: { type: 'array', items: { type: 'string' } },
                stdoutLines: { type: 'integer', description: 'Total de linhas recebidas desde o início.' },
                stderrLines: { type: 'integer' },
              },
            },
          },
        },
        HistoryItem: {
          type: 'object',
          properties: {
            jobId: { type: 'string', format: 'uuid' },
            source: { type: 'string', example: 'C:\\Dados' },
            destination: { type: 'string', example: 'D:\\Backup\\Dados' },
            mirror: { type: 'boolean', description: 'Se o job foi executado com /MIR.' },
            status: {
              type: 'string',
              enum: ['running', 'no_changes', 'completed', 'completed_with_warnings', 'failed', 'cancelled'],
            },
            exitCode: { type: 'integer', nullable: true, description: 'Nulo enquanto roda, se cancelado ou se o processo não iniciou.' },
            startedAt: { type: 'string', format: 'date-time' },
            finishedAt: { type: 'string', format: 'date-time', nullable: true },
            durationSeconds: { type: 'integer' },
            command: { type: 'string' },
            stats: {
              type: 'object',
              nullable: true,
              description: 'Tabela de resumo do Robocopy (melhor esforço; nula se indisponível).',
              properties: {
                dirs: { $ref: '#/components/schemas/SummaryRow' },
                files: { $ref: '#/components/schemas/SummaryRow' },
                bytes: { $ref: '#/components/schemas/SummaryRow' },
              },
            },
          },
        },
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Requisição inválida' },
            message: { type: 'string', example: 'Os campos "source" e "destination" são obrigatórios.' },
          },
        },
      },
    },
  },
  apis: [path.join(__dirname, '../routes/*.js').replace(/\\/g, '/')],
};

module.exports = swaggerJsdoc(options);