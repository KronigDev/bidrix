import { buildApp } from './app.ts';
import { ensureSetupToken } from './auth/bootstrap.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db/pool.ts';
import { recoverGames, startHeartbeat } from './game/recovery.ts';
import { RetentionService } from './game/retention.ts';
import { seedContent } from './question-sets/seed.ts';

const SHUTDOWN_TIMEOUT_MS = 10_000;

/** Startpunkt des Produktionsservers. Migrationen laufen separat (`node src/migrate-cli.ts`). */
async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const database = createDb(config.databaseUrl, { max: config.dbPoolMax });
  const now = Date.now;
  const app = await buildApp({ config, db: database, database, clock: now });
  const services = app.bidrix;
  if (!services) throw new Error('services missing');

  await ensureSetupToken({ db: database, dataDir: config.dataDir, log: app.log, now });
  if (config.seedContent) {
    const seeded = await seedContent(database.db, config.contentDir);
    if (seeded.imported > 0 || seeded.updated > 0)
      app.log.info(seeded, 'shipped question sets imported or updated');
  }
  const recovered = await recoverGames({ db: database.db, games: services.games, now, log: app.log });
  if (recovered.paused.length > 0)
    app.log.info({ rooms: recovered.paused.length }, 'running games paused after restart');
  const heartbeat = startHeartbeat(database.db, now);
  await heartbeat.beat();
  const stopRetention = new RetentionService({ db: database.db, config }).schedule(now, app.log);

  // Letzte Absicherung: ein unbehandelter Fehler wird protokolliert, beendet aber nicht alle laufenden Spiele.
  process.on('unhandledRejection', (err: unknown) => {
    app.log.error({ err }, 'unhandled rejection');
  });

  await app.listen({ port: config.port, host: config.host });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'shutting down');
    const force = setTimeout(() => {
      app.log.error('shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();
    heartbeat.stop();
    stopRetention();
    app
      .close()
      .then(() => database.close())
      .then(
        () => process.exit(0),
        (err: unknown) => {
          app.log.error({ err }, 'shutdown failed');
          process.exit(1);
        },
      );
  };
  process.once('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    shutdown('SIGINT');
  });
}

main().catch((err: unknown) => {
  // Konfigurationsfehler nennen nur Variablennamen, nie Werte.
  process.stderr.write(`Bidrix konnte nicht starten: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
