import { QuestionSchema, type Question } from '@bidrix/shared';

/**
 * CSV-Austauschformat (eine Zeile pro Antwort, Fragen = aufeinanderfolgende Zeilen mit gleichem `prompt`):
 * prompt;category;answer;aliases;points;rank;hint;source;as_of – Trennzeichen `;` oder `,`, Aliasse mit `|`.
 */
export const CSV_COLUMNS = [
  'prompt',
  'category',
  'answer',
  'aliases',
  'points',
  'rank',
  'hint',
  'source',
  'as_of',
] as const;
type Column = (typeof CSV_COLUMNS)[number];

export interface CsvError {
  line: number;
  message: string;
}

export interface CsvPreview {
  questions: Question[];
  errors: CsvError[];
}

interface Row {
  line: number;
  cells: string[];
}

function detectDelimiter(header: string): ';' | ',' {
  return (header.match(/;/gu)?.length ?? 0) >= (header.match(/,/gu)?.length ?? 0) ? ';' : ',';
}

/** RFC-4180-Parser mit Anführungszeichen, verdoppelten Quotes und Zeilenumbrüchen in Zellen. */
export function parseCsv(text: string): { rows: Row[]; delimiter: string } {
  const src = text.replace(/^\uFEFF/u, '');
  const firstLine = src.split(/\r?\n/u, 1)[0] ?? '';
  const d = detectDelimiter(firstLine);
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === d) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      cells.push(cell);
      rows.push({ line: rowLine, cells });
      cells = [];
      cell = '';
      line++;
      rowLine = line;
    } else cell += ch;
  }
  if (cell !== '' || cells.length > 0) {
    cells.push(cell);
    rows.push({ line: rowLine, cells });
  }
  return { rows: rows.filter((r) => r.cells.some((c) => c.trim() !== '')), delimiter: d };
}

const INT = /^\d+$/u;

export function previewCsv(text: string): CsvPreview {
  const { rows } = parseCsv(text);
  const errors: CsvError[] = [];
  const header = rows.shift();
  if (!header) return { questions: [], errors: [{ line: 1, message: 'Die Datei ist leer.' }] };
  const index = new Map<Column, number>();
  const names = header.cells.map((c) => c.trim().toLowerCase());
  for (const col of CSV_COLUMNS) {
    const i = names.indexOf(col);
    if (i >= 0) index.set(col, i);
  }
  for (const req of ['prompt', 'answer'] as const) {
    if (!index.has(req))
      errors.push({ line: header.line, message: `Spalte „${req}“ fehlt in der Kopfzeile.` });
  }
  if (errors.length > 0) return { questions: [], errors };
  const get = (r: Row, c: Column) => {
    const i = index.get(c);
    return i === undefined ? '' : (r.cells[i] ?? '').trim();
  };

  const groups: { line: number; rows: Row[] }[] = [];
  for (const r of rows) {
    const prompt = get(r, 'prompt');
    if (prompt === '') {
      errors.push({ line: r.line, message: 'Frage (prompt) fehlt.' });
      continue;
    }
    const last = groups.at(-1);
    if (last && get(last.rows[0] as Row, 'prompt') === prompt) last.rows.push(r);
    else groups.push({ line: r.line, rows: [r] });
  }

  const questions: Question[] = [];
  groups.forEach((g, qi) => {
    const first = g.rows[0] as Row;
    const answers: Question['answers'] = [];
    const hints: string[] = [];
    let rowError = false;
    for (const [ai, r] of g.rows.entries()) {
      const text = get(r, 'answer');
      const points = get(r, 'points');
      const rank = get(r, 'rank');
      if (text === '') {
        errors.push({ line: r.line, message: 'Antwort fehlt.' });
        rowError = true;
        continue;
      }
      if ((points !== '' && !INT.test(points)) || (rank !== '' && !INT.test(rank))) {
        errors.push({ line: r.line, message: 'Punkte und Rang müssen ganze Zahlen sein.' });
        rowError = true;
        continue;
      }
      const hint = get(r, 'hint');
      if (hint !== '' && !hints.includes(hint)) hints.push(hint);
      answers.push({
        id: `a${String(ai + 1)}`,
        text,
        aliases: get(r, 'aliases')
          .split('|')
          .map((a) => a.trim())
          .filter(Boolean),
        points: points === '' ? null : Number(points),
        rank: rank === '' ? null : Number(rank),
      });
    }
    if (rowError) return;
    const asOf = get(first, 'as_of');
    const candidate = {
      id: `q${String(qi + 1)}`,
      prompt: get(first, 'prompt'),
      category: get(first, 'category') || 'Allgemein',
      description: null,
      hints,
      source: get(first, 'source') || null,
      asOf: asOf === '' ? null : asOf,
      ordered: answers.some((a) => a.rank !== null),
      mediaRef: null,
      answers,
    };
    const parsed = QuestionSchema.safeParse(candidate);
    if (parsed.success) questions.push(parsed.data);
    else
      for (const issue of parsed.error.issues)
        errors.push({
          line: g.line,
          message: `${issue.path.join('.')}: ${issue.message}`.replace(/^: /u, ''),
        });
  });
  if (rows.length === 0) errors.push({ line: header.line + 1, message: 'Keine Datenzeilen gefunden.' });
  return { questions, errors };
}

const FORMULA = /^[=+\-@\t\r]/u;

function csvCell(v: string | number | null): string {
  let s = v === null ? '' : String(v);
  if (FORMULA.test(s)) s = `'${s}`;
  return /[";\n\r,]/u.test(s) ? `"${s.replace(/"/gu, '""')}"` : s;
}

export function exportCsv(questions: Question[]): string {
  const lines = [CSV_COLUMNS.join(';')];
  for (const q of questions) {
    q.answers.forEach((a, i) => {
      lines.push(
        [
          q.prompt,
          q.category,
          a.text,
          a.aliases.join('|'),
          a.points,
          a.rank,
          q.hints[i] ?? '',
          q.source,
          q.asOf,
        ]
          .map(csvCell)
          .join(';'),
      );
    });
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
