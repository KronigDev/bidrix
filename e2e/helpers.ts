import type { APIRequestContext, Page } from '@playwright/test';

export const origin = (): string => {
  const o = process.env.BX_ORIGIN;
  if (!o) throw new Error('BX_ORIGIN fehlt – game.spec startet den Stack in beforeAll');
  return o;
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** HTTP-Aufruf mit Session-Cookies des Kontexts, CSRF-Token und passendem Origin. */
export async function call<T = unknown>(
  req: APIRequestContext,
  method: string,
  path: string,
  data?: unknown,
  base = origin(),
): Promise<T> {
  const r = await raw(req, method, path, data, base);
  if (!r.ok) throw new Error(`${method} ${path} → ${String(r.status)} ${r.text}`);
  return (r.status === 204 ? null : JSON.parse(r.text)) as T;
}

/** Wie `call`, wirft aber nicht – für Negativtests. */
export async function raw(
  req: APIRequestContext,
  method: string,
  path: string,
  data?: unknown,
  base = origin(),
  opts: { csrf?: boolean } = {},
): Promise<{ ok: boolean; status: number; text: string }> {
  const headers: Record<string, string> = { origin: base };
  if (opts.csrf !== false) {
    const csrf = ((await (await req.get(`${base}/api/session/csrf`)).json()) as { token: string }).token;
    headers['x-bidrix-csrf'] = csrf;
  }
  const r = await req.fetch(`${base}${path}`, { method, data, headers });
  return { ok: r.ok(), status: r.status(), text: await r.text() };
}

export interface HostGame {
  phase: string;
  version: number;
  round: {
    questionIndex: number;
    activePlayerId: string | null;
    reveals: { answerId: string; byPlayerId: string | null }[];
  } | null;
  players: { id: string; name: string; score: number }[];
}

export function roomApi(req: APIRequestContext, roomId: string, base = origin()) {
  const detail = () =>
    call<{ room: { code: string; displayToken: string; spectatorToken: string }; game: HostGame | null }>(
      req,
      'GET',
      `/api/rooms/${roomId}`,
      undefined,
      base,
    );
  return {
    detail,
    game: async () => (await detail()).game,
    async waitFor(pred: (g: HostGame | null) => boolean, what: string): Promise<HostGame | null> {
      let last: HostGame | null = null;
      for (let i = 0; i < 100; i++) {
        const g = (await detail()).game;
        last = g;
        if (pred(g)) return g;
        await sleep(150);
      }
      throw new Error(`Zustand nicht erreicht: ${what} (zuletzt: ${last?.phase ?? 'kein Spiel'})`);
    },
  };
}

/** Eindeutige Texte, damit Lecks in Payloads sicher erkennbar sind. */
export const SET = {
  title: 'E2E Fantasieplaneten',
  q1: {
    prompt: 'Nenne die drei Monde von Xylarion.',
    answers: [
      { id: 'm1', text: 'Quorvanth', aliases: ['Qvanth'] },
      { id: 'm2', text: 'Belmyrask', aliases: ['Belmy'] },
      { id: 'm3', text: 'Toskellune', aliases: ['Toskel'] },
    ],
  },
  q2: {
    prompt: 'Nenne die zwei Ozeane von Xylarion.',
    answers: [
      { id: 'o1', text: 'Vardomeer', aliases: [] },
      { id: 'o2', text: 'Krystelsee', aliases: [] },
    ],
  },
} as const;

export function setFile() {
  const q = (
    id: string,
    def: { prompt: string; answers: readonly { id: string; text: string; aliases: readonly string[] }[] },
  ) => ({
    id,
    prompt: def.prompt,
    category: 'Astronomie',
    description: null,
    hints: [],
    source: 'Erfunden für Tests',
    asOf: null,
    ordered: false,
    mediaRef: null,
    answers: def.answers.map((a) => ({ ...a, aliases: [...a.aliases], points: null, rank: null })),
  });
  return {
    format: 'bidrix.question-set',
    version: 1,
    title: SET.title,
    description: 'Testset mit erfundenen Begriffen.',
    category: 'Test',
    difficulty: 'easy',
    tags: ['e2e'],
    language: 'de',
    questions: [q('q1', SET.q1), q('q2', SET.q2)],
  };
}

/** Sammelt alles, was eine Seite über WebSocket und Socket.IO-Polling empfängt. */
export function recordTraffic(page: Page): { all: () => string } {
  const chunks: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => {
      chunks.push(typeof f.payload === 'string' ? f.payload : f.payload.toString('utf8'));
    });
  });
  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/socket.io/') && !url.includes('/api/')) return;
    void res
      .text()
      .then((t) => chunks.push(t))
      .catch(() => undefined);
  });
  return { all: () => chunks.join('\n') };
}

/** Regie-Kommando über einen Socket-Client: mit aktueller Version, wartet auf den neuen Stand. */
export async function hostCommand(
  c: {
    view: { version: number } | null;
    command: (cmd: Record<string, unknown>) => Promise<{ ok: boolean; version?: number; error?: string }>;
    waitVersion: (v: number) => Promise<number>;
  },
  command: Record<string, unknown>,
): Promise<{ ok: boolean; version?: number; error?: string }> {
  if (!c.view) await c.waitVersion(0);
  const r = await c.command({ ...command, expectedVersion: c.view?.version ?? 0 });
  if (r.ok && typeof r.version === 'number') await c.waitVersion(r.version);
  return r;
}
