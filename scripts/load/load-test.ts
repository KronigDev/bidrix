/**
 * Reproduzierbarer Lasttest (§31): N parallele Räume mit je einem Moderator und M Spielern über echte
 * Socket.IO-Verbindungen. Spielt komplette Runden (Intro, Bedenkzeit mit Notizen, Antwortzüge mit
 * Bewertung, Rundenende, Rangliste, nächste Runde) und misst:
 * - Kommando-Latenz: Senden bis Bestätigung (ack), je Kommandotyp und gesamt
 * - Fan-out: Senden bis alle Spieler des Raums den neuen Stand erhalten haben
 * - CPU und RSS des Serverprozesses sowie DB-Verbindungen alle 500 ms
 *
 * Aufruf: node scripts/load/load-test.ts --rooms 10 --players 6 --rounds 2
 * Ohne --origin startet das Skript einen eigenen Stack (PostgreSQL in Docker + Server) und räumt ihn ab.
 * Mit --origin wird eine laufende Instanz genutzt (Passwort in BIDRIX_LOAD_PASSWORD, optional --pid).
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { startStack, type Stack } from '../../apps/web/scripts/stack.ts';
import { HttpClient, LiveClient, type CommandAck } from './client.ts';
import { loadPg, startSampler } from './sampler.ts';
import { parseArgs, summarize, type LoadArgs } from './stats.ts';

interface HostViewLite {
  version: number;
  phase: string;
  round: {
    questionIndex: number;
    activePlayerId: string | null;
    reveals: { answerId: string }[];
  } | null;
  questions: { answers: { id: string; text: string }[] }[];
}
interface PlayerViewLite {
  version: number;
  phase: string;
}

const LIVE = new Set([
  'round_intro',
  'thinking',
  'thinking_done',
  'player_select',
  'answering',
  'answer_submitted',
  'answer_review',
]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sammelt Messwerte aller Räume. */
class Metrics {
  readonly ack = new Map<string, number[]>();
  readonly fanout: number[] = [];
  readonly notesAck: number[] = [];
  readonly join: number[] = [];
  readonly connect: number[] = [];
  readonly errors = new Map<string, number>();
  /** Bis zu drei Beispiele je Fehlercode. */
  readonly errorSamples: string[] = [];
  readonly #sampled = new Map<string, number>();
  commands = 0;

  addAck(type: string, ms: number): void {
    const list = this.ack.get(type) ?? [];
    list.push(ms);
    this.ack.set(type, list);
    this.commands++;
  }

  error(code: string, detail: string): void {
    this.errors.set(code, (this.errors.get(code) ?? 0) + 1);
    const n = this.#sampled.get(code) ?? 0;
    if (n < 3) this.errorSamples.push(`${code}: ${detail}`);
    this.#sampled.set(code, n + 1);
  }
}

interface Ctx {
  args: LoadArgs;
  origin: string;
  base: string;
  host: HttpClient;
  questionSetId: string;
  metrics: Metrics;
}

interface Player {
  id: string;
  live: LiveClient<PlayerViewLite>;
}

class RoomRun {
  readonly #ctx: Ctx;
  readonly #index: number;
  host!: LiveClient<HostViewLite>;
  players: Player[] = [];
  roomId = '';
  completedRounds = 0;
  finished = false;

  constructor(ctx: Ctx, index: number) {
    this.#ctx = ctx;
    this.#index = index;
  }

  get #m(): Metrics {
    return this.#ctx.metrics;
  }

  get #view(): HostViewLite {
    if (!this.host.view) throw new Error('Kein Host-Zustand');
    return this.host.view;
  }

  async setup(): Promise<void> {
    const { args, origin, base, host, questionSetId } = this.#ctx;
    const { room } = await host.request<{ room: { id: string; code: string } }>('POST', '/api/rooms', {
      name: `Lasttest ${String(this.#index + 1)}`,
      questionSetId,
      config: {
        rounds: args.rounds,
        thinkingSeconds: null,
        answerSeconds: null,
        minPlayers: Math.min(2, args.players),
        maxPlayers: args.players,
      },
    });
    this.roomId = room.id;
    this.players = await Promise.all(
      Array.from({ length: args.players }, async (_, i) => {
        // Jeder Spieler ist ein eigenes Gerät: eigene (simulierte) IP über X-Forwarded-For.
        const ip = `10.${String(100 + (this.#index >> 8))}.${String(this.#index & 255)}.${String(i + 1)}`;
        const http = new HttpClient(origin, base, ip);
        const t0 = performance.now();
        const joined = await http.request<{ participantId: string }>('POST', `/api/join/${room.code}`, {
          name: `Spieler ${String(i + 1)}`,
          avatarSeed: `seed-${String(this.#index)}-${String(i)}`,
        });
        const t1 = performance.now();
        this.#m.join.push(t1 - t0);
        const live = await LiveClient.connect<PlayerViewLite>(
          base,
          origin,
          { kind: 'player', roomId: room.id },
          http.cookieHeader(),
        );
        this.#m.connect.push(performance.now() - t1);
        return { id: joined.participantId, live };
      }),
    );
    const t1 = performance.now();
    this.host = await LiveClient.connect<HostViewLite>(
      base,
      origin,
      { kind: 'host', roomId: room.id },
      host.cookieHeader(),
    );
    this.#m.connect.push(performance.now() - t1);
    await this.host.waitVersion(0);
    // Alle Spieler im Stand des Hosts.
    await Promise.all(this.players.map((p) => p.live.waitVersion(this.#view.version)));
  }

  /** Sendet ein Kommando, misst ack-Latenz und Fan-out an alle Spieler. Liefert die neue Version. */
  async #send(client: LiveClient<{ version: number }>, command: Record<string, unknown>): Promise<number> {
    const type = `${client === this.host ? 'host' : 'player'} ${String(command.type)}`;
    const t0 = performance.now();
    let ack: CommandAck;
    try {
      ack = await client.command(command);
    } catch (e) {
      this.#m.error('ACK_TIMEOUT', `${type}: ${String(e)}`);
      throw e;
    }
    this.#m.addAck(String(command.type), performance.now() - t0);
    if (!ack.ok) {
      this.#m.error(ack.error, `${type}: ${ack.message ?? ''}`);
      throw new Error(`${type} → ${ack.error}`);
    }
    try {
      const times = await Promise.all(this.players.map((p) => p.live.waitVersion(ack.version)));
      this.#m.fanout.push(Math.max(...times) - t0);
      await this.host.waitVersion(ack.version);
    } catch (e) {
      this.#m.error('STATE_TIMEOUT', `${type}: ${String(e)}`);
      throw e;
    }
    return ack.version;
  }

  async #hostCommand(command: Record<string, unknown>): Promise<void> {
    await sleep(this.#ctx.args.thinkMs);
    await this.#send(this.host, { ...command, expectedVersion: this.#view.version });
  }

  #player(id: string | null | undefined): Player {
    const p = this.players.find((x) => x.id === id);
    if (!p) throw new Error(`Spieler ${String(id)} nicht gefunden`);
    return p;
  }

  /** Bedenkzeit: jeder Spieler schreibt drei Notizen nacheinander und meldet sich fertig. */
  async #think(): Promise<void> {
    await Promise.all(
      this.players.map(async (p, i) => {
        const items: { id: string; text: string; used: boolean }[] = [];
        for (let n = 0; n < 3; n++) {
          await sleep(150 + ((i * 37 + n * 53) % 200));
          items.push({ id: randomUUID(), text: `Idee ${String(n + 1)} von ${String(i + 1)}`, used: false });
          const t0 = performance.now();
          let r: { ok: boolean; error?: string };
          try {
            r = await p.live.notes(items);
          } catch (e) {
            this.#m.error('ACK_TIMEOUT', `notes:update: ${String(e)}`);
            throw e;
          }
          this.#m.notesAck.push(performance.now() - t0);
          if (!r.ok) {
            this.#m.error(r.error ?? 'NOTES_FAILED', 'notes:update');
            throw new Error(`notes:update → ${String(r.error)}`);
          }
        }
        await this.#send(p.live, { type: 'thinking.done', done: true });
      }),
    );
  }

  async #turns(): Promise<void> {
    const attempts = this.#ctx.args.attempts ?? this.players.length;
    await this.#hostCommand({ type: 'turns.open' });
    await this.#hostCommand({ type: 'turn.start', playerId: this.#view.round?.activePlayerId });
    for (let n = 0; n < attempts && this.#view.phase === 'answering'; n++) {
      const v = this.#view;
      const r = v.round;
      if (!r) break;
      const q = v.questions[r.questionIndex];
      const open = q?.answers.find((a) => !r.reveals.some((x) => x.answerId === a.id));
      if (!open) break;
      const wrong = n % 3 === 2;
      const active = this.#player(r.activePlayerId);
      await sleep(200);
      await this.#send(active.live, {
        type: 'answer.submit',
        text: wrong ? 'Sicher falsch' : open.text,
        noteItemId: null,
      });
      await this.#hostCommand(
        wrong
          ? { type: 'answer.judge', verdict: 'wrong', answerId: null }
          : { type: 'answer.judge', verdict: 'correct', answerId: open.id },
      );
    }
  }

  async play(): Promise<void> {
    await Promise.all(this.players.map((p) => this.#send(p.live, { type: 'player.ready', ready: true })));
    await this.#hostCommand({ type: 'game.start' });
    for (let round = 0; round < this.#ctx.args.rounds; round++) {
      await this.#hostCommand({ type: 'round.intro' });
      await this.#hostCommand({ type: 'thinking.start' });
      await this.#think();
      await this.#hostCommand({ type: 'thinking.end' });
      await this.#turns();
      if (LIVE.has(this.#view.phase)) await this.#hostCommand({ type: 'round.end' });
      await this.#hostCommand({ type: 'standings.show' });
      await this.#hostCommand({ type: 'round.next' });
      this.completedRounds++;
    }
    this.finished = this.#view.phase === 'finished';
  }

  close(): void {
    this.host.close();
    for (const p of this.players) p.live.close();
  }
}

function environment(): Record<string, unknown> {
  const cpus = os.cpus();
  const docker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' });
  return {
    os: `${os.type()} ${os.release()} (${os.version()})`,
    arch: os.arch(),
    cpuModel: cpus[0]?.model.trim() ?? 'unbekannt',
    logicalCores: cpus.length,
    totalMemGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    node: process.version,
    docker: docker.status === 0 ? docker.stdout.trim() : null,
  };
}

async function postgresVersion(ownerUrl: string | null): Promise<string | null> {
  if (!ownerUrl) return null;
  const { Client } = loadPg();
  const c = new Client({ connectionString: ownerUrl });
  await c.connect();
  try {
    const row = (await c.query('select version() as v')).rows[0] as { v: string } | undefined;
    return row?.v ?? null;
  } finally {
    await c.end();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let stack: Stack | null = null;
  const cleanup = async () => {
    const s = stack;
    stack = null;
    if (s) await s.stop();
  };
  process.once('SIGINT', () => {
    void cleanup().finally(() => process.exit(130));
  });

  const runs: RoomRun[] = [];
  let sampler: Awaited<ReturnType<typeof startSampler>> | null = null;
  try {
    let origin: string;
    let password: string;
    let pid = args.pid;
    let ownerUrl: string | null = null;
    const env = {
      // Grenzen für den Test anheben, falls die Stufe es verlangt; Standard 50 Räume / 12 Spieler.
      MAX_ROOMS: String(Math.max(50, args.rooms)),
      MAX_PLAYERS_PER_ROOM: String(Math.max(12, args.players)),
      // Simulierte Geräte-IPs (X-Forwarded-For) nur von localhost vertrauen.
      TRUST_PROXY: '127.0.0.1',
    };
    if (args.origin) {
      origin = args.origin;
      password = process.env.BIDRIX_LOAD_PASSWORD ?? '';
      if (!password) throw new Error('BIDRIX_LOAD_PASSWORD fehlt für --origin');
    } else {
      process.stderr.write(`Starte Stack auf Port ${String(args.port)} …\n`);
      stack = await startStack({ port: args.port, env });
      origin = stack.origin;
      pid = stack.serverPid;
      ownerUrl = stack.ownerUrl;
      password = randomBytes(18).toString('base64url');
      await new HttpClient(origin, origin.replace('localhost', '127.0.0.1')).request('POST', '/api/setup', {
        token: stack.setupToken,
        username: args.user,
        password,
      });
    }
    const base = origin.replace('//localhost', '//127.0.0.1');
    const host = new HttpClient(origin, base);
    await host.request('POST', '/api/auth/login', { username: args.user, password });
    const { sets } = await host.request<{ sets: { id: string }[] }>(
      'GET',
      '/api/question-sets?status=published',
    );
    const questionSetId = sets[0]?.id;
    if (!questionSetId) throw new Error('Kein veröffentlichtes Fragenset vorhanden');

    const metrics = new Metrics();
    const ctx: Ctx = { args, origin, base, host, questionSetId, metrics };
    sampler = await startSampler(pid, ownerUrl, stack ? `bidrix-stack-${String(args.port)}` : null);
    // Ruhewert erfassen, bevor Last entsteht.
    const s0 = sampler;
    for (let i = 0; i < 40 && pid !== null && s0.proc.length < 2; i++) await sleep(250);
    const cpuStart = process.cpuUsage();

    // Aufbau: Räume nacheinander anlegen, Spieler je Raum parallel beitreten lassen.
    const tSetup = performance.now();
    for (let i = 0; i < args.rooms; i++) {
      const run = new RoomRun(ctx, i);
      try {
        await run.setup();
        runs.push(run);
      } catch (e) {
        metrics.error('SETUP_FAILED', String(e));
        run.close();
        break;
      }
    }
    const setupMs = performance.now() - tSetup;
    const sockets = runs.reduce((n, r) => n + r.players.length + 1, 0);
    process.stderr.write(`${String(runs.length)} Räume, ${String(sockets)} Sockets verbunden. Spiele …\n`);

    const tPlay = performance.now();
    const playStartedAt = Date.now();
    const outcomes = await Promise.allSettled(
      runs.map(async (r, i) => {
        await sleep((i * 97) % Math.max(1, args.thinkMs));
        await r.play();
      }),
    );
    const playMs = performance.now() - tPlay;
    const playEndedAt = Date.now();
    const cpuSelf = process.cpuUsage(cpuStart);
    await sampler.stop();

    const during = sampler.proc.filter((s) => s.t >= playStartedAt && s.t <= playEndedAt);
    const pgDuring = sampler.container.filter((s) => s.t >= playStartedAt && s.t <= playEndedAt);
    const dbDuring = sampler.db.filter((s) => s.t >= playStartedAt && s.t <= playEndedAt);
    const allAcks = [...metrics.ack.values()].flat();
    const summary = {
      timestamp: new Date().toISOString(),
      args: { ...args },
      serverEnv: args.origin ? null : env,
      environment: { ...environment(), postgres: await postgresVersion(ownerUrl) },
      rooms: { requested: args.rooms, created: runs.length, finished: runs.filter((r) => r.finished).length },
      sockets: { players: runs.reduce((n, r) => n + r.players.length, 0), hosts: runs.length },
      failedRooms: outcomes.flatMap((o, i) =>
        o.status === 'rejected' ? [{ room: i, reason: String(o.reason) }] : [],
      ),
      durationMs: { setup: Math.round(setupMs), play: Math.round(playMs) },
      commands: {
        total: metrics.commands,
        perSecond: Math.round((metrics.commands / (playMs / 1000)) * 10) / 10,
      },
      latencyMs: {
        commandAck: summarize(allAcks),
        fanout: summarize(metrics.fanout),
        notesAck: summarize(metrics.notesAck),
        joinHttp: summarize(metrics.join),
        socketConnect: summarize(metrics.connect),
        byCommand: Object.fromEntries([...metrics.ack].sort().map(([k, v]) => [k, summarize(v)])),
      },
      server: {
        samples: during.length,
        cpuPercentOfOneCore: summarize(during.map((s) => s.cpuPercent)),
        rssMb: summarize(during.map((s) => s.rssMb)),
        rssMbIdle: sampler.proc[0]?.rssMb ?? null,
        rssMbBeforePlay: sampler.proc.filter((s) => s.t < playStartedAt).at(-1)?.rssMb ?? null,
        rssMbAfterPlay: sampler.proc.at(-1)?.rssMb ?? null,
      },
      postgresContainer: {
        samples: pgDuring.length,
        cpuPercentOfOneCore: summarize(pgDuring.map((s) => s.cpuPercent)),
        memMb: summarize(pgDuring.map((s) => s.memMb)),
      },
      db: {
        connections: summarize(dbDuring.map((s) => s.total)),
        nonIdle: summarize(dbDuring.map((s) => s.active)),
      },
      loadGenerator: {
        cpuPercentOfOneCore: Math.round(((cpuSelf.user + cpuSelf.system) / 1000 / playMs) * 1000) / 10,
      },
      errors: Object.fromEntries(metrics.errors),
      errorSamples: metrics.errorSamples,
    };
    const json = JSON.stringify(summary, null, 2);
    process.stdout.write(`${json}\n`);
    const dir = resolve(import.meta.dirname, 'results');
    await mkdir(dir, { recursive: true });
    const file = resolve(
      dir,
      `${summary.timestamp.replace(/[:.]/gu, '-')}-${String(args.rooms)}x${String(args.players)}.json`,
    );
    await writeFile(file, `${json}\n`);
    process.stderr.write(`Ergebnis: ${file}\n`);
    process.exitCode = metrics.errors.size > 0 || summary.failedRooms.length > 0 ? 1 : 0;
  } finally {
    for (const r of runs) r.close();
    await sampler?.stop();
    await cleanup();
  }
}

await main();
