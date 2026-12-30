// .env zo vroeg mogelijk inladen, zodat top-level process.env reads de waarden uit het .env bestand zien.
import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { maakAccessLog } from './common/access-log';
import { AppModule } from './app.module';
import { WinstonModule } from 'nest-winston';
import * as winston from 'winston';
import { HeartbeatTransport } from './mqtt/heartbeat.transport';
import { APPLICATIE } from './mqtt/heartbeat.bericht';
import { maakFileTransports, seqNiveau } from './common/file-log';
import { SeqTransport } from '@datalust/winston-seq';

const createLogger = () => WinstonModule.createLogger({
  level: process.env.LOGGER_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  defaultMeta: {
    Application: APPLICATIE,
    Instance: process.env.INSTANCE || 'Local',
    Environment: process.env.NODE_ENV || 'Local',
  },
  transports: [
    new HeartbeatTransport(),          // iedere ERROR geeft een heartbeat (zie HeartbeatService)
    new winston.transports.Console({
      level: 'info',                   // verbose en debug gaan alleen naar het logbestand
      format: winston.format.combine(
        winston.format.colorize({ all: true }),
        winston.format.simple(),
      ),
    }),
    ...maakFileTransports('helios2chat.log'),   // alleen als LOGGER_FILE_DIR gezet is
    ...(process.env.LOGGER_SERVER_URL ? [new SeqTransport({
      level: seqNiveau(),
      serverUrl: process.env.LOGGER_SERVER_URL,
      apiKey: process.env.LOGGER_API_KEY,
      onError: (e: Error) => { console.error(e); },
      handleExceptions: true,
      handleRejections: true,
    })] : []),
  ],
});

async function bootstrap() {
  // HTTP app (i.p.v. createApplicationContext) omdat Google Chat events via HTTP binnenkomen
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: createLogger(),
  });
  const logger = new Logger('Application');

  // Achter een reverse proxy (Nginx Proxy Manager) is req.ip anders het adres van de proxy. Met TRUST_PROXY (bijv. 1)
  // neemt Express het echte adres van de client uit X-Forwarded-For, o.a. voor de access log
  if (process.env.TRUST_PROXY !== undefined) {
    app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  }

  // Access log van alle HTTP requests in het combined formaat, als ACCESS_LOG_DIR gezet is (zie access-log.ts)
  const accessLog = maakAccessLog();
  if (accessLog) {
    app.use(accessLog);
  }

  const port = Number(process.env.PORT) || 3001;
  await app.listen(port);

  logger.log(`helios2chat started, listening on port ${port}`);

  const shutdown = async (signal: string) => {
    logger.log(`Received ${signal}, shutting down gracefully...`);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start application:', err);
  process.exit(1);
});
