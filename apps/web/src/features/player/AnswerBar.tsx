import { ListChecks, Send, X } from 'lucide-react';
import type { SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, Input } from '../../ui/index.ts';

export interface AnswerDraft {
  text: string;
  noteItemId: string | null;
}

export const EMPTY_DRAFT: AnswerDraft = { text: '', noteItemId: null };

interface AnswerBarProps {
  draft: AnswerDraft;
  onDraft: (d: AnswerDraft) => void;
  onSubmit: () => void;
  onPass: () => void;
  busy: 'submit' | 'pass' | null;
}

/**
 * Antwortleiste des aktiven Spielers, unten fixiert (Safe Area). Der Entwurf lebt im Elternteil,
 * damit Live-Updates ihn nicht zurücksetzen und das Antippen eines Listeneintrags ihn füllen kann.
 */
export function AnswerBar({ draft, onDraft, onSubmit, onPass, busy }: AnswerBarProps) {
  const { t } = useTranslation();
  const empty = draft.text.trim() === '';
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!empty && busy === null) onSubmit();
  };
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
      <form onSubmit={submit} className="mx-auto grid max-w-2xl gap-2 px-4 pt-3 pb-3">
        {draft.noteItemId ? (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <ListChecks aria-hidden strokeWidth={1.5} className="size-3.5" />
            {t('player.answer.fromNote')}
          </p>
        ) : null}
        <div className="relative">
          <Input
            aria-label={t('player.answer.label')}
            placeholder={t('player.answer.placeholder')}
            value={draft.text}
            maxLength={2000}
            enterKeyHint="send"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              onDraft({ text: e.target.value, noteItemId: e.target.value ? draft.noteItemId : null });
            }}
            className="h-12 pr-12 text-base"
          />
          {!empty ? (
            <IconButton
              label={t('player.answer.clear')}
              icon={<X strokeWidth={1.5} />}
              onClick={() => {
                onDraft({ text: '', noteItemId: null });
              }}
              className="absolute top-1/2 right-0.5 size-11 -translate-y-1/2"
            />
          ) : null}
        </div>
        <div className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-2">
          <Button
            variant="secondary"
            size="lg"
            busy={busy === 'pass'}
            disabled={busy === 'submit'}
            onClick={onPass}
          >
            {t('player.answer.pass')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            icon={<Send strokeWidth={1.5} />}
            disabled={empty || busy === 'pass'}
            busy={busy === 'submit'}
          >
            {t('player.answer.submit')}
          </Button>
        </div>
      </form>
    </div>
  );
}
