import { BidrixQuestionSetFileSchema, type QuestionSetFile } from '@bidrix/shared';
import { z } from 'zod';

/**
 * Prompt für „Mit KI erstellen“. Bidrix ruft selbst keine KI auf: Der Text wird kopiert und in einen beliebigen
 * Assistenten eingefügt. Die Sprache des Prompts folgt der Sprache des Sets (nicht der Oberfläche).
 */

export type PromptLang = 'de' | 'en';
export type PromptMode = 'json' | 'api';

export interface AiPromptOptions {
  lang: PromptLang;
  topic: string;
  questionCount: number;
  answersPerQuestion: number;
  mode: PromptMode;
  origin: string;
}

/** Gültiges Minimalbeispiel: eine ungeordnete Frage mit Aliassen, eine geordnete mit Rängen. */
export function exampleFile(lang: PromptLang): QuestionSetFile {
  const de = lang === 'de';
  const plain = (id: string, text: string, aliases: string[] = []) => ({
    id,
    text,
    aliases,
    points: null,
    rank: null,
  });
  return {
    format: 'bidrix.question-set',
    version: 1,
    title: de ? 'Beispiel: Europa und Weltraum' : 'Example: Europe and space',
    description: de ? 'Zwei kurze Beispielfragen.' : 'Two short example questions.',
    category: de ? 'Geografie' : 'Geography',
    difficulty: 'easy',
    tags: [de ? 'Beispiel' : 'example'],
    language: lang,
    questions: [
      {
        id: 'q1',
        prompt: de ? 'Nenne die Nachbarländer Österreichs.' : 'Name the countries that border Austria.',
        category: de ? 'Geografie' : 'Geography',
        description: null,
        hints: [de ? 'Es sind acht Länder.' : 'There are eight countries.'],
        source: de ? 'Wikipedia: Österreich' : 'Wikipedia: Austria',
        asOf: null,
        ordered: false,
        mediaRef: null,
        answers: de
          ? [
              plain('a1', 'Deutschland', ['BRD']),
              plain('a2', 'Tschechien', ['Tschechische Republik']),
              plain('a3', 'Slowakei'),
              plain('a4', 'Ungarn'),
              plain('a5', 'Slowenien'),
              plain('a6', 'Italien'),
              plain('a7', 'Schweiz'),
              plain('a8', 'Liechtenstein'),
            ]
          : [
              plain('a1', 'Germany'),
              plain('a2', 'Czechia', ['Czech Republic']),
              plain('a3', 'Slovakia'),
              plain('a4', 'Hungary'),
              plain('a5', 'Slovenia'),
              plain('a6', 'Italy'),
              plain('a7', 'Switzerland'),
              plain('a8', 'Liechtenstein'),
            ],
      },
      {
        id: 'q2',
        prompt: de
          ? 'Die drei größten Planeten des Sonnensystems nach Durchmesser, vom größten an.'
          : 'The three largest planets of the solar system by diameter, largest first.',
        category: de ? 'Weltraum' : 'Space',
        description: null,
        hints: [],
        source: 'NASA Planetary Fact Sheet',
        asOf: null,
        ordered: true,
        mediaRef: null,
        answers: [
          { id: 'a1', text: 'Jupiter', aliases: [], points: null, rank: 1 },
          { id: 'a2', text: 'Saturn', aliases: [], points: null, rank: 2 },
          { id: 'a3', text: 'Uranus', aliases: [], points: null, rank: 3 },
        ],
      },
    ],
  };
}

function jsonSchema(): string {
  const schema = z.toJSONSchema(BidrixQuestionSetFileSchema, {
    target: 'draft-2020-12',
    io: 'input',
    unrepresentable: 'any',
  });
  return JSON.stringify(schema);
}

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;

interface Texts {
  intro: (o: AiPromptOptions, topic: string) => string;
  formatHead: string;
  formatBody: string;
  rulesHead: string;
  rules: string[];
  schemaHead: string;
  exampleHead: string;
  outputJson: string;
  apiHead: string;
  apiBody: (origin: string) => string;
  apiSteps: string[];
  anyTopic: string;
}

const TEXTS: Record<PromptLang, Texts> = {
  de: {
    anyTopic: 'ein Thema deiner Wahl',
    intro: (o, topic) =>
      `Erstelle ein Fragenset für das Bietquiz „Wer bietet mehr?“ (Bidrix) zum Thema: ${topic}.\n` +
      `Umfang: ${String(o.questionCount)} Fragen mit jeweils etwa ${String(o.answersPerQuestion)} gültigen Antworten. ` +
      'Schreibe alle Texte auf Deutsch.\n' +
      'Bei Bidrix bieten Teams, wie viele Antworten einer Liste sie nennen können („Ich nenne 12!“), und müssen ' +
      'das danach beweisen. Jede Frage braucht deshalb eine geschlossene, vollständige Liste: eine Top-N-Liste ' +
      '(z. B. „Die 20 größten Städte Deutschlands“) oder eine feste Menge (z. B. „Alle 16 Bundesländer“).',
    formatHead: '## Format',
    formatBody:
      'Austauschformat `bidrix.question-set`, Version 1 (`"format": "bidrix.question-set"`, `"version": 1`). ' +
      'Felder je Frage: `id`, `prompt`, `category`, `description` (oder null), `hints` (0–5 Hinweise), `source` ' +
      '(Quelle oder null), `asOf` (Datenstand JJJJ-MM-TT oder null), `ordered`, `mediaRef` (null) und `answers`. ' +
      'Felder je Antwort: `id`, `text`, `aliases` (alternative Schreibweisen und Synonyme), `points` (immer null – ' +
      'Bidrix wertet über Gebote) und `rank` (Platz in der Rangfolge oder null).',
    rulesHead: '## Regeln',
    rules: [
      'Bietformat: Jede Frage hat mindestens 20 Antworten (ideal 20–50), sonst lohnt sich das Bieten nicht; ' +
        'unter 10 Antworten warnt Bidrix. Die Liste muss abgeschlossen sein, damit eine Antwort eindeutig richtig ' +
        'oder falsch ist; „Nenne beliebige …“-Fragen sind ungeeignet.',
      'Erfinde keine Fakten. Nimm nur Antworten auf, die du sicher belegen kannst; lass eine Frage lieber weg.',
      'Gib bei jeder Frage in `source` die Quelle an (z. B. Organisation, Statistik oder Nachschlagewerk).',
      'Setze `asOf` (JJJJ-MM-TT, Datenstand) bei allem, was sich ändern kann (Rekorde, Bevölkerung, ' +
        'Mitgliedschaften, Top-N-Listen); sonst null.',
      'Trage in `aliases` übliche Schreibweisen, Abkürzungen und Synonyme ein. Innerhalb einer Frage darf kein Text ' +
        'und kein Alias bei zwei Antworten vorkommen (Groß-/Kleinschreibung und Satzzeichen zählen nicht).',
      'Ranking nur mit `rank`: Bei einer Rangfolge setze `"ordered": true` und gib jeder Antwort einen eindeutigen ' +
        '`rank` ab 1. Ohne Rangfolge gilt `"ordered": false` und `"rank": null`.',
      'IDs müssen innerhalb einer Frage eindeutig sein (z. B. `a1`, `a2`), Fragen-IDs innerhalb des Sets (`q1`, `q2`).',
      'Nenne in der Frage die Listengröße oder die Abgrenzung (z. B. „Nenne die 20 …“, „Nenne alle …“).',
    ],
    schemaHead: '## JSON Schema',
    exampleHead: '## Gültiges Beispiel',
    outputJson:
      '## Ausgabe\nAntworte ausschließlich mit dem JSON-Objekt in einem ```json-Block – ohne weiteren Text. ' +
      'Ich füge es danach in Bidrix ein und prüfe es dort.',
    apiHead: '## Über die API anlegen',
    apiBody: (origin) =>
      `Lege das Set direkt in Bidrix an (${origin}). Das persönliche API-Token liegt in der Umgebungsvariable ` +
      '`$BIDRIX_TOKEN` (Format `bxp_…`); gib es nie aus. Die vollständige API-Beschreibung steht unter ' +
      `${origin}/api/v1/openapi.json, das JSON Schema unter ${origin}/api/v1/schema/question-set.json.`,
    apiSteps: [
      'Speichere das JSON-Objekt als `set.json` und prüfe es (Antwort: `valid`, `errors` mit Pfaden):',
      'Behebe alle gemeldeten Fehler und prüfe erneut. Lege das Set dann als Entwurf an (Antwort: `id`):',
      'Weitere Fragen kannst du anhängen (`{"questions": [...]}`):',
      'Veröffentliche nur, wenn ich es ausdrücklich verlange. Nenne mir am Ende die `id` des Sets.',
    ],
  },
  en: {
    anyTopic: 'a topic of your choice',
    intro: (o, topic) =>
      `Create a question set for the bidding quiz "Wer bietet mehr?" (Bidrix) on the topic: ${topic}.\n` +
      `Size: ${String(o.questionCount)} questions with about ${String(o.answersPerQuestion)} valid answers each. ` +
      'Write all texts in English.\n' +
      'In Bidrix teams bid on how many answers of a list they can name ("I can name 12!") and then have to prove ' +
      'it. Every question therefore needs a closed, complete list: a top-N list (e.g. "The 20 largest cities in ' +
      'Germany") or a fixed set (e.g. "All 16 federal states").',
    formatHead: '## Format',
    formatBody:
      'Exchange format `bidrix.question-set`, version 1 (`"format": "bidrix.question-set"`, `"version": 1`). ' +
      'Fields per question: `id`, `prompt`, `category`, `description` (or null), `hints` (0–5 hints), `source` ' +
      '(source or null), `asOf` (data as of YYYY-MM-DD or null), `ordered`, `mediaRef` (null) and `answers`. ' +
      'Fields per answer: `id`, `text`, `aliases` (alternative spellings and synonyms), `points` (always null – ' +
      'Bidrix scores by bids) and `rank` (position in the ranking or null).',
    rulesHead: '## Rules',
    rules: [
      'Bidding format: every question has at least 20 answers (ideally 20-50), otherwise bidding is pointless; ' +
        'Bidrix warns below 10 answers. The list must be closed so an answer is clearly right or wrong; ' +
        '"name any ..." questions are unsuitable.',
      'Do not invent facts. Only include answers you can reliably back up; rather leave a question out.',
      'Put the source in `source` for every question (e.g. organisation, statistic or reference work).',
      'Set `asOf` (YYYY-MM-DD, date of the data) for anything that can change (records, population, ' +
        'memberships, top-N lists); otherwise null.',
      'Put common spellings, abbreviations and synonyms in `aliases`. Within a question no text or alias may belong ' +
        'to two answers (case and punctuation are ignored).',
      'Ranking only with `rank`: for a ranking set `"ordered": true` and give every answer a unique `rank` starting ' +
        'at 1. Without a ranking use `"ordered": false` and `"rank": null`.',
      'IDs must be unique within a question (e.g. `a1`, `a2`), question IDs within the set (`q1`, `q2`).',
      'State the list size or boundary in the question (e.g. "Name the 20 ...", "Name all ...").',
    ],
    schemaHead: '## JSON Schema',
    exampleHead: '## Valid example',
    outputJson:
      '## Output\nReply only with the JSON object in a ```json block – no other text. ' +
      'I will paste it into Bidrix and validate it there.',
    apiHead: '## Create it via the API',
    apiBody: (origin) =>
      `Create the set directly in Bidrix (${origin}). The personal API token is in the environment variable ` +
      '`$BIDRIX_TOKEN` (format `bxp_…`); never print it. The full API description is at ' +
      `${origin}/api/v1/openapi.json, the JSON Schema at ${origin}/api/v1/schema/question-set.json.`,
    apiSteps: [
      'Save the JSON object as `set.json` and validate it (response: `valid`, `errors` with paths):',
      'Fix every reported error and validate again. Then create the set as a draft (response: `id`):',
      'You can append more questions (`{"questions": [...]}`):',
      'Only publish when I explicitly ask for it. Tell me the `id` of the set at the end.',
    ],
  },
};

function curl(origin: string, path: string, data: string): string {
  return [
    `curl -sS -X POST "${origin}${path}" \\`,
    '  -H "Authorization: Bearer $BIDRIX_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    `  --data ${data}`,
  ].join('\n');
}

export function buildAiPrompt(o: AiPromptOptions): string {
  const tx = TEXTS[o.lang];
  const origin = o.origin.replace(/\/+$/u, '');
  const topic = o.topic.trim() || tx.anyTopic;
  const parts = [
    tx.intro(o, topic),
    `${tx.formatHead}\n${tx.formatBody}`,
    `${tx.rulesHead}\n${tx.rules.map((r, i) => `${String(i + 1)}. ${r}`).join('\n')}`,
    `${tx.schemaHead}\n${fence('json', jsonSchema())}`,
    `${tx.exampleHead}\n${fence('json', JSON.stringify(exampleFile(o.lang), null, 2))}`,
  ];
  if (o.mode === 'json') {
    parts.push(tx.outputJson);
  } else {
    const [validate, create, append, publish] = tx.apiSteps;
    parts.push(
      [
        tx.apiHead,
        tx.apiBody(origin),
        '',
        `1. ${String(validate)}`,
        fence('sh', curl(origin, '/api/v1/question-sets/validate', '@set.json')),
        `2. ${String(create)}`,
        fence('sh', curl(origin, '/api/v1/question-sets', '@set.json')),
        `3. ${String(append)}`,
        fence('sh', curl(origin, '/api/v1/question-sets/<id>/questions', '@more.json')),
        `4. ${String(publish)}`,
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}
