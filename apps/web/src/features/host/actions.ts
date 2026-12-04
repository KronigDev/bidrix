import type { HostView } from '@bidrix/game-engine';
import { isAllowed, type Phase } from '@bidrix/shared';
import type { Command } from '../../lib/socket.ts';
import type { ShortcutKey } from '../../lib/shortcuts.ts';

export interface ControlAction {
  id: string;
  command: Command;
  labelKey: string;
  labelArgs?: Record<string, string>;
  shortcut?: ShortcutKey;
  tone: 'primary' | 'secondary' | 'danger';
  group: 'flow' | 'judge' | 'timer' | 'game' | 'undo';
  primary?: boolean;
  confirm?: boolean;
  disabled?: boolean;
}

const TIMER_STEP_MS = 10_000;

export function currentQuestion(v: HostView) {
  return v.round ? (v.questions[v.round.questionIndex] ?? null) : null;
}

export function pendingAttempt(v: HostView) {
  const a = v.round?.attempts.at(-1);
  return a?.verdict === 'pending' ? a : null;
}

/** Lösung, die Enter als richtig bestätigen würde: exakter Treffer (noch verdeckt) oder die zugeordnete. */
export function suggestedAnswerId(v: HostView): string | null {
  if (!pendingAttempt(v)) return null;
  if (v.round?.assignedAnswerId) return v.round.assignedAnswerId;
  const exact = v.pendingMatch?.exact;
  return exact && !exact.revealed ? exact.answerId : null;
}

/** Lösung für ein Duplikat: zugeordnet, exakter oder bester Vorschlag – aber nur, wenn sie schon aufgedeckt ist. */
export function duplicateAnswerId(v: HostView): string | null {
  if (!pendingAttempt(v)) return null;
  const revealed = (id: string) => v.round?.reveals.some((r) => r.answerId === id) ?? false;
  const assigned = v.round?.assignedAnswerId;
  if (assigned) return revealed(assigned) ? assigned : null;
  const exact = v.pendingMatch?.exact;
  if (exact) return exact.revealed ? exact.answerId : null;
  return v.pendingMatch?.suggestions.find((x) => x.revealed)?.answerId ?? null;
}

const allowed = (type: string, phase: Phase) => isAllowed(type, phase, 'host');

/** Reine Ableitung der Regie-Aktionen aus Phase und Übergangstabelle; genau eine Primäraktion je laufender Phase. */
export function availableActions(v: HostView): ControlAction[] {
  const phase = v.phase;
  const name = (id: string | null | undefined) => v.players.find((p) => p.id === id)?.name ?? '';
  const out: ControlAction[] = [];
  const flow = (id: string, command: Command, extra: Partial<ControlAction> = {}) => {
    out.push({ id, command, labelKey: `control.a.${id}`, tone: 'secondary', group: 'flow', ...extra });
  };
  const primary = { primary: true, tone: 'primary', shortcut: 'N' } as const;
  const r = v.round;

  switch (phase) {
    case 'lobby':
      flow('game.start', { type: 'game.start' }, primary);
      break;
    case 'round_prep':
      flow('round.intro', { type: 'round.intro' }, primary);
      flow('round.skip', { type: 'round.skip' }, { confirm: true });
      break;
    case 'round_intro':
      flow('thinking.start', { type: 'thinking.start' }, primary);
      flow('round.skip', { type: 'round.skip' }, { confirm: true });
      break;
    case 'thinking':
      flow('thinking.end', { type: 'thinking.end' }, primary);
      break;
    case 'thinking_done':
      flow('turns.open', { type: 'turns.open' }, primary);
      break;
    case 'player_select': {
      const first = r?.activePlayerId ?? r?.order[0] ?? null;
      flow(
        'turn.start',
        { type: 'turn.start', playerId: first ?? '' },
        { ...primary, labelArgs: { name: name(first) }, disabled: !first },
      );
      break;
    }
    case 'answering':
      flow(
        'answer.pass',
        { type: 'answer.pass' },
        { ...primary, labelArgs: { name: name(r?.activePlayerId) } },
      );
      flow('turn.skip', { type: 'turn.skip' });
      break;
    case 'answer_submitted':
    case 'answer_review': {
      const answerId = suggestedAnswerId(v);
      const duplicateId = duplicateAnswerId(v);
      const q = currentQuestion(v);
      const text = q?.answers.find((a) => a.id === answerId)?.text;
      out.push({
        id: 'judge.correct',
        command: { type: 'answer.judge', verdict: 'correct', answerId },
        labelKey: text ? 'control.a.judge.correctAs' : 'control.a.judge.correct',
        labelArgs: text ? { answer: text } : undefined,
        shortcut: 'Enter',
        tone: 'primary',
        group: 'judge',
        primary: true,
        disabled: answerId === null,
      });
      out.push({
        id: 'judge.wrong',
        command: { type: 'answer.judge', verdict: 'wrong', answerId: null },
        labelKey: 'control.a.judge.wrong',
        shortcut: 'F',
        tone: 'danger',
        group: 'judge',
      });
      out.push({
        id: 'judge.duplicate',
        command: { type: 'answer.judge', verdict: 'duplicate', answerId: duplicateId },
        labelKey: 'control.a.judge.duplicate',
        shortcut: 'D',
        tone: 'secondary',
        group: 'judge',
        disabled: duplicateId === null,
      });
      flow('turn.skip', { type: 'turn.skip' });
      break;
    }
    case 'round_resolution':
      flow('standings.show', { type: 'standings.show' }, primary);
      flow(
        'reveal.all',
        { type: 'reveal.all' },
        {
          disabled: (() => {
            const q = currentQuestion(v);
            return !q || q.answers.every((a) => r?.reveals.some((x) => x.answerId === a.id));
          })(),
        },
      );
      flow('round.repeat', { type: 'round.repeat' }, { confirm: true });
      break;
    case 'standings': {
      const last = v.roundsPlayed >= v.config.rounds;
      out.push({
        id: 'round.next',
        command: { type: 'round.next' },
        labelKey: last ? 'control.a.round.finish' : 'control.a.round.next',
        tone: 'primary',
        group: 'flow',
        primary: true,
        shortcut: 'N',
      });
      flow('round.repeat', { type: 'round.repeat' }, { confirm: true });
      break;
    }
    case 'paused':
      flow('game.resume', { type: 'game.resume' }, primary);
      break;
    default:
      break;
  }

  if (allowed('round.end', phase)) flow('round.end', { type: 'round.end' });

  if (
    (phase === 'thinking' || phase === 'answering') &&
    v.timer &&
    v.timer.durationMs !== null &&
    !v.timer.expired
  ) {
    const running = v.timer.running;
    const t = (id: string, command: Command, extra: Partial<ControlAction> = {}) => {
      out.push({ id, command, labelKey: `control.a.${id}`, tone: 'secondary', group: 'timer', ...extra });
    };
    t(
      running ? 'timer.pause' : 'timer.resume',
      { type: running ? 'timer.pause' : 'timer.resume' },
      { shortcut: 'Space' },
    );
    t('timer.minus', { type: 'timer.adjust', deltaMs: -TIMER_STEP_MS });
    t('timer.plus', { type: 'timer.adjust', deltaMs: TIMER_STEP_MS });
    t('timer.reset', { type: 'timer.reset' });
  }

  const game = (id: string, extra: Partial<ControlAction> = {}) => {
    if (allowed(id, phase))
      out.push({
        id,
        command: { type: id },
        labelKey: `control.a.${id}`,
        tone: 'secondary',
        group: 'game',
        ...extra,
      });
  };
  if (phase !== 'paused') game('game.pause');
  game('game.end', { confirm: true, tone: 'danger' });
  if (phase !== 'lobby') game('game.abort', { confirm: true, tone: 'danger' });

  if (allowed('undo', phase)) {
    out.push({
      id: 'undo',
      command: { type: 'undo' },
      labelKey: 'control.a.undo',
      shortcut: 'U',
      tone: 'secondary',
      group: 'undo',
      disabled: v.undoAvailable === 0,
    });
  }
  return out;
}
