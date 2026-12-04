import type { Question, QuestionSetFile } from '@bidrix/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.ts';

/** Antwortformen der Server-Routen unter /api/question-sets (siehe apps/server/src/question-sets). */

export type SetStatus = 'draft' | 'published' | 'archived';
export type Visibility = 'private' | 'instance';
export type Difficulty = QuestionSetFile['difficulty'];
export type SetLanguage = QuestionSetFile['language'];

export interface SetSummary {
  id: string;
  title: string;
  description: string;
  category: string;
  difficulty: Difficulty;
  tags: string[];
  language: SetLanguage;
  visibility: Visibility;
  status: SetStatus;
  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
  latestVersion: number | null;
}

export interface SetListItem extends SetSummary {
  owner: string | null;
  questionCount: number;
  canEdit: boolean;
}

export interface SetDetail {
  set: SetSummary & { canEdit: boolean; hasUnpublishedChanges: boolean };
  questions: Question[];
}

export interface SetMeta {
  title: string;
  description: string;
  category: string;
  difficulty: Difficulty;
  tags: string[];
  language: SetLanguage;
  visibility: Visibility;
}

export interface CsvPreview {
  questions: Question[];
  errors: { line: number; message: string }[];
}

export const setsKey = ['question-sets'] as const;
export const setKey = (id: string) => ['question-sets', id] as const;

export function useSets() {
  return useQuery({
    queryKey: setsKey,
    queryFn: async () => (await api.get<{ sets: SetListItem[] }>('/api/question-sets')).sets,
  });
}

export function useSet(id: string) {
  return useQuery({
    queryKey: setKey(id),
    queryFn: () => api.get<SetDetail>(`/api/question-sets/${encodeURIComponent(id)}`),
  });
}

export function exportHref(id: string, format: 'json' | 'csv'): string {
  return `/api/question-sets/${encodeURIComponent(id)}/export?format=${format}`;
}

export function formatDate(iso: string, lang: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(d);
}

let seq = 0;
/** Lokale IDs für neue Fragen/Antworten; der Server vergibt beim Speichern eigene. */
export function localId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${String(seq)}`;
}
