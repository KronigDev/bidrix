import { QuestionSetFileSchema } from '@bidrix/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { buildAiPrompt, exampleFile } from '../src/features/sets/aiPrompt.ts';
import { renderApp, stubFetch } from './render.tsx';

const ME = { user: { id: 'u1', username: 'anna', role: 'admin', mustChangePassword: false } };

function listItem(over: Record<string, unknown>) {
  return {
    id: 's1',
    title: 'Hauptstädte',
    description: '',
    category: 'Geografie',
    difficulty: 'medium',
    tags: [],
    language: 'de',
    visibility: 'private',
    status: 'draft',
    ownerId: 'u1',
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    latestVersion: null,
    owner: 'anna',
    questionCount: 3,
    canEdit: true,
    ...over,
  };
}

const SETS = {
  sets: [
    listItem({ id: 's1', title: 'Hauptstädte Europas', category: 'Geografie' }),
    listItem({ id: 's2', title: 'Chemische Elemente', category: 'Wissenschaft', status: 'published' }),
    listItem({ id: 's3', title: 'Olympische Sportarten', category: 'Sport' }),
  ],
};

const QUESTION = {
  id: 'q1',
  prompt: 'Nenne die Nachbarländer Österreichs',
  category: 'Geografie',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: false,
  mediaRef: null,
  answers: [
    { id: 'a1', text: 'Deutschland', aliases: [], points: null, rank: null },
    { id: 'a2', text: 'Italien', aliases: [], points: null, rank: null },
  ],
};

const DETAIL = {
  set: {
    ...listItem({ id: 's1', title: 'Nachbarn' }),
    hasUnpublishedChanges: true,
  },
  questions: [QUESTION],
};

function validFile() {
  return {
    format: 'bidrix.question-set',
    version: 1,
    title: 'Planeten',
    description: '',
    category: 'Weltraum',
    difficulty: 'easy',
    tags: [],
    language: 'de',
    questions: [QUESTION],
  };
}

describe('ai prompt', () => {
  test('embedded json schema is bidrix only', () => {
    const p = buildAiPrompt({
      lang: 'de',
      topic: 'Flüsse',
      questionCount: 3,
      answersPerQuestion: 20,
      origin: 'https://quiz.example',
      mode: 'json',
    });
    expect(p).not.toContain('listrix.question-set');
    expect(p).toContain('bidrix.question-set');
    const m = /## JSON Schema\n```json\n(.*)\n```/u.exec(p);
    expect(m).not.toBeNull();
    expect(JSON.parse(m?.[1] ?? '{}')).not.toHaveProperty('oneOf');
  });

  test('ai prompt contains format, rules, example and api calls only in api mode', () => {
    const base = {
      lang: 'de' as const,
      topic: 'Flüsse in Europa',
      questionCount: 8,
      answersPerQuestion: 12,
      origin: 'https://quiz.example',
    };
    const json = buildAiPrompt({ ...base, mode: 'json' });
    const apiMode = buildAiPrompt({ ...base, mode: 'api' });
    for (const p of [json, apiMode]) {
      expect(p).toContain('bidrix.question-set');
      expect(p).toContain('"version": 1');
      expect(p).toContain('Flüsse in Europa');
      expect(p).toContain('8');
      expect(p).toContain('12');
      expect(p).toContain('asOf');
      expect(p).toContain('aliases');
      expect(p).toContain('rank');
      expect(p).toContain('source');
      expect(p).toContain(JSON.stringify(exampleFile('de'), null, 2));
    }
    expect(json).not.toContain('curl');
    expect(json).not.toContain('$BIDRIX_TOKEN');
    expect(json).not.toContain('/api/v1/question-sets');
    expect(apiMode).toContain('curl');
    expect(apiMode).toContain('$BIDRIX_TOKEN');
    expect(apiMode).toContain('https://quiz.example/api/v1/question-sets');
    expect(apiMode).toContain('https://quiz.example/api/v1/question-sets/validate');
    expect(apiMode).toContain('https://quiz.example/api/v1/openapi.json');
    const en = buildAiPrompt({ ...base, lang: 'en', mode: 'json' });
    expect(en).toContain('"language": "en"');
    expect(en).not.toBe(json);
  });

  test('the example in the ai prompt validates against QuestionSetFileSchema', () => {
    for (const lang of ['de', 'en'] as const) {
      const r = QuestionSetFileSchema.safeParse(exampleFile(lang));
      expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
      const ordered = exampleFile(lang).questions.find((q) => q.ordered);
      expect(ordered?.answers.every((a) => a.rank !== null)).toBe(true);
    }
  });
});

describe('question set library', () => {
  test('library filters by search', async () => {
    const user = userEvent.setup();
    stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets': [200, SETS] });
    renderApp('/app/sets');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    await user.type(screen.getByRole('searchbox', { name: 'Fragensets durchsuchen' }), 'chem');
    await waitFor(() => {
      expect(within(table).getAllByRole('row')).toHaveLength(2);
    });
    expect(within(table).getByRole('link', { name: 'Chemische Elemente' })).toBeTruthy();
    await user.clear(screen.getByRole('searchbox', { name: 'Fragensets durchsuchen' }));
    await user.type(screen.getByRole('searchbox', { name: 'Fragensets durchsuchen' }), 'zzz');
    expect(await screen.findByText('Keine Fragensets gefunden')).toBeTruthy();
  });

  test('pasted ai json with errors shows paths', async () => {
    const user = userEvent.setup();
    stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets': [200, SETS] });
    renderApp('/app/sets');
    await user.click(await screen.findByRole('button', { name: 'Mit KI erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: 'Ergebnis importieren' }));
    const bad = validFile();
    bad.questions = [{ ...QUESTION, answers: [{ ...QUESTION.answers[0], text: '' }] }] as never;
    fireEvent.change(within(dialog).getByLabelText('Antwort der KI (JSON)'), {
      target: { value: JSON.stringify(bad) },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Prüfen' }));
    expect(await within(dialog).findByText('questions.0.answers.0.text')).toBeTruthy();
    expect(within(dialog).getByText('Pflichtfeld.')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Als Entwurf importieren' })).toBeNull();
  });

  test('pasted ai json in a code fence imports after validation', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/auth/me': [200, ME],
      'GET /api/question-sets': [200, SETS],
      'POST /api/question-sets/import/json': [201, { id: 'new1' }],
      'GET /api/question-sets/new1': [200, DETAIL],
    });
    const { router } = renderApp('/app/sets');
    await user.click(await screen.findByRole('button', { name: 'Mit KI erstellen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: 'Ergebnis importieren' }));
    fireEvent.change(within(dialog).getByLabelText('Antwort der KI (JSON)'), {
      target: { value: `Hier ist dein Set:\n\`\`\`json\n${JSON.stringify(validFile())}\n\`\`\`` },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Prüfen' }));
    expect(await within(dialog).findByText('Planeten')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Als Entwurf importieren' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/app/sets/new1');
    });
    expect(calls.find((c) => c.url === '/api/question-sets/import/json')?.body).toEqual(validFile());
  });

  test('csv preview lists line errors', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/auth/me': [200, ME],
      'GET /api/question-sets': [200, SETS],
      'POST /api/question-sets/import/csv/preview': [
        200,
        { questions: [QUESTION], errors: [{ line: 3, message: 'Antwort fehlt.' }] },
      ],
    });
    renderApp('/app/sets');
    await user.click(await screen.findByRole('button', { name: 'Importieren' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: 'CSV' }));
    const csv = 'prompt;answer\nFrage;Antwort\nFrage;';
    fireEvent.change(within(dialog).getByLabelText('CSV-Inhalt'), { target: { value: csv } });
    await user.click(within(dialog).getByRole('button', { name: 'Vorschau' }));
    expect(await within(dialog).findByText('Zeile 3')).toBeTruthy();
    expect(within(dialog).getByText('Antwort fehlt.')).toBeTruthy();
    expect(calls.find((c) => c.url === '/api/question-sets/import/csv/preview')?.body).toEqual({ text: csv });
    expect(within(dialog).getByRole('button', { name: 'CSV importieren' })).toHaveProperty('disabled', true);
  });
});

describe('question set editor', () => {
  test('editor blocks save with field errors', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets/s1': [200, DETAIL] });
    renderApp('/app/sets/s1/edit');
    const prompt = await screen.findByLabelText('Fragestellung');
    await user.clear(prompt);
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Pflichtfeld.')).toBeTruthy();
    expect(prompt.getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  test('editor marks duplicate answers as conflict and blocks save', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets/s1': [200, DETAIL] });
    renderApp('/app/sets/s1/edit');
    const second = await screen.findByLabelText('Antwort 2');
    await user.clear(second);
    await user.type(second, 'deutschland');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText(/kommt schon in Antwort 1 vor/u)).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  test('editor saves questions with aliases via put', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/auth/me': [200, ME],
      'GET /api/question-sets/s1': [200, DETAIL],
      'PUT /api/question-sets/s1/questions': [200, { ok: true }],
    });
    renderApp('/app/sets/s1/edit');
    const alias = await screen.findByLabelText('Neuer Alias für Antwort 1');
    await user.type(alias, 'BRD{Enter}');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true);
    });
    const body = calls.find((c) => c.method === 'PUT')?.body as { questions: (typeof QUESTION)[] };
    expect(body.questions[0]?.answers[0]?.aliases).toEqual(['BRD']);
    expect(body.questions[0]?.prompt).toBe(QUESTION.prompt);
  });

  test('pasting several lines adds one answer per line', async () => {
    const user = userEvent.setup();
    stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets/s1': [200, DETAIL] });
    renderApp('/app/sets/s1/edit');
    const input = await screen.findByLabelText('Neue Antwort');
    await user.click(input);
    await user.paste('Schweiz\nUngarn\n\nSlowenien');
    expect(screen.getByLabelText<HTMLInputElement>('Antwort 3').value).toBe('Schweiz');
    expect(screen.getByLabelText<HTMLInputElement>('Antwort 5').value).toBe('Slowenien');
    expect(screen.queryByLabelText('Antwort 6')).toBeNull();
  });
});

describe('question set details', () => {
  test('details show unpublished hint and publish creates a version', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/auth/me': [200, ME],
      'GET /api/question-sets/s1': [200, DETAIL],
      'POST /api/question-sets/s1/publish': [200, { version: 1 }],
    });
    renderApp('/app/sets/s1');
    expect(await screen.findByRole('heading', { name: 'Nachbarn', level: 1 })).toBeTruthy();
    expect(screen.getByText(/Unveröffentlichte Änderungen/u)).toBeTruthy();
    expect(screen.getByText('Nenne die Nachbarländer Österreichs')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'JSON exportieren' }).getAttribute('href')).toBe(
      '/api/question-sets/s1/export?format=json',
    );
    await user.click(screen.getByRole('button', { name: 'Veröffentlichen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/question-sets/s1/publish')).toBe(true);
    });
  });

  const UP_TO_DATE = {
    ...DETAIL,
    set: { ...DETAIL.set, status: 'published', latestVersion: 3, hasUnpublishedChanges: false },
  };

  test('publish is disabled on details and in the editor when nothing changed since the last version', async () => {
    stubFetch({ 'GET /api/auth/me': [200, ME], 'GET /api/question-sets/s1': [200, UP_TO_DATE] });
    const { unmount } = renderApp('/app/sets/s1');
    await screen.findByRole('heading', { name: 'Nachbarn', level: 1 });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Veröffentlichen' }).disabled).toBe(true);
    unmount();
    renderApp('/app/sets/s1/edit');
    await screen.findByLabelText('Fragestellung');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Veröffentlichen' }).disabled).toBe(true);
  });

  test('a publish without changes says so instead of announcing a new version', async () => {
    const user = userEvent.setup();
    stubFetch({
      'GET /api/auth/me': [200, ME],
      'GET /api/question-sets/s1': [200, DETAIL],
      'POST /api/question-sets/s1/publish': [200, { version: 3, created: false }],
    });
    renderApp('/app/sets/s1');
    await screen.findByRole('heading', { name: 'Nachbarn', level: 1 });
    await user.click(screen.getByRole('button', { name: 'Veröffentlichen' }));
    expect(await screen.findByText('Keine Änderungen – Version 3 ist aktuell.')).toBeTruthy();
  });
});
