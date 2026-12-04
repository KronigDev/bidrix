import { BidrixQuestionSetFileSchema, QuestionSchema } from '@bidrix/shared';
import { z } from 'zod';

/** JSON Schema des Austauschformats, erzeugt aus dem Zod-Schema (Quelle der Wahrheit). */
export function questionSetJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(BidrixQuestionSetFileSchema, {
      target: 'draft-2020-12',
      io: 'input',
      unrepresentable: 'any',
    }),
    $id: 'bidrix.question-set.v1',
    title: 'Bidrix-Fragenset',
    description:
      'Austauschformat für Bidrix-Fragensets. Jede Frage hat eine Liste gültiger Antworten mit optionalen Aliassen ' +
      '(alternative Schreibweisen). Bei geordneten Fragen (ordered: true) braucht jede Antwort einen eindeutigen Rang. ' +
      'Antworten und Aliasse einer Frage dürfen nach Normalisierung (Kleinschreibung, Satzzeichen entfernt) nicht kollidieren.',
  };
}

const error = {
  description: 'Fehler',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              requestId: { type: 'string' },
              details: {},
            },
            required: ['code', 'message', 'requestId'],
          },
        },
      },
    },
  },
};

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const fileBody = {
  required: true,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/QuestionSetFile' } } },
};
const read = [{ bearer: ['question-sets:read'] }];
const write = [{ bearer: ['question-sets:write'] }];
const errors = { '400': error, '401': error, '403': error, '404': error, '429': error };

/** OpenAPI-3.1-Beschreibung der Fragenset-API für KI-Assistenten und Skripte. */
export function openApiDocument(serverUrl: string): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Bidrix Fragenset-API',
      version: '1',
      description:
        'Eigene Listen (Fragensets) per API anlegen und pflegen – z. B. durch einen KI-Assistenten. ' +
        'Ein persönliches Token erzeugst du in Bidrix unter Einstellungen → API-Tokens. ' +
        'Neue Sets sind private Entwürfe; nach POST /question-sets/{id}/publish sind sie spielbar.',
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    security: read,
    paths: {
      '/question-sets': {
        get: {
          summary: 'Sichtbare Fragensets auflisten',
          security: read,
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'status', in: 'query', schema: { enum: ['draft', 'published', 'archived'] } },
          ],
          responses: { '200': { description: 'Liste' }, ...errors },
        },
        post: {
          summary: 'Neues Fragenset als privaten Entwurf anlegen',
          security: write,
          requestBody: fileBody,
          responses: { '201': { description: 'Angelegt, liefert { id }' }, ...errors },
        },
      },
      '/question-sets/validate': {
        post: {
          summary: 'Fragenset prüfen, ohne es zu speichern',
          security: read,
          requestBody: fileBody,
          responses: {
            '200': {
              description:
                '{ valid, errors: [{ path, message }], warnings: [{ path, code, message }], questionCount }',
            },
            ...errors,
          },
        },
      },
      '/question-sets/{id}': {
        parameters: [idParam],
        get: {
          summary: 'Fragenset im Austauschformat lesen',
          security: read,
          responses: { '200': { description: 'Set' }, ...errors },
        },
        put: {
          summary: 'Metadaten und alle Fragen ersetzen',
          security: write,
          requestBody: fileBody,
          responses: { '200': { description: 'Ersetzt' }, ...errors },
        },
        delete: {
          summary: 'Fragenset löschen',
          security: write,
          responses: { '204': { description: 'Gelöscht' }, '409': error, ...errors },
        },
      },
      '/question-sets/{id}/questions': {
        parameters: [idParam],
        post: {
          summary: 'Fragen anhängen',
          security: write,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    questions: { type: 'array', items: { $ref: '#/components/schemas/Question' } },
                  },
                  required: ['questions'],
                },
              },
            },
          },
          responses: { '200': { description: '{ questionCount }' }, ...errors },
        },
      },
      '/question-sets/{id}/publish': {
        parameters: [idParam],
        post: {
          summary: 'Aktuellen Stand als neue Version veröffentlichen (nur bei inhaltlicher Änderung)',
          security: write,
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: { type: 'object', properties: { visibility: { enum: ['private', 'instance'] } } },
              },
            },
          },
          responses: {
            '200': {
              description:
                '{ version, created } – created ist false, wenn sich der Inhalt seit der letzten Version nicht geändert hat (dann gibt es keine neue Version).',
            },
            ...errors,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'Persönliches Bidrix-API-Token (bxp_…)' },
      },
      schemas: {
        QuestionSetFile: questionSetJsonSchema(),
        Question: z.toJSONSchema(QuestionSchema, {
          target: 'draft-2020-12',
          io: 'input',
          unrepresentable: 'any',
        }),
      },
    },
  };
}
