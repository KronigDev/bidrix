import type { HostView, ProofAttempt } from '@bidrix/game-engine';
import { isAllowed, type Phase } from '@bidrix/shared';
import type { Command } from '../../lib/socket.ts';

export interface ControlAction {
  id: string;
  command: Command;
  labelKey: string;
  labelArgs?: Record<string, string | number>;
  /** Anzeige des Kürzels (Kbd). */
  shortcut?: string;
  tone: 'primary' | 'secondary' | 'danger';
  group: 'flow' | 'timer' | 'game' | 'undo';
  primary?: boolean;
  confirm?: boolean;
  disabled?: boolean;
  /** Wird im Pult der Phase (BidDesk) gezeigt, nicht in der Aktionsspalte; das Kürzel gilt trotzdem. */
  inDesk?: boolean;
  /** Zusatz hinter dem Label („Rückgängig: Gebot 3 (Team 1)“): eigener Übersetzungsschlüssel. */
  detail?: { key: string; args: Record<string, string | number> };
}

export const TIMER_STEP_MS = 10_000;
const TIMED: readonly Phase[] = ['thinking', 'bidding', 'proving'];

export function currentQuestion(v: HostView) {
  return v.round ? (v.questions[v.round.questionIndex] ?? null) : null;
}

/** Phase, in der die Runde steht – bei Pause die unterbrochene. */
export function shownPhase(v: HostView): Phase {
  return v.phase === 'paused' ? (v.paused?.resumePhase ?? v.phase) : v.phase;
}

export function sideOf(v: HostView, id: string | null | undefined) {
  return v.sides.find((x) => x.id === id) ?? null;
}

/** Offene Versuche der Beweisphase in Einreichungsreihenfolge. */
export function pendingAttempts(v: HostView): ProofAttempt[] {
  return v.round?.proving?.attempts.filter((a) => a.verdict === 'pending') ?? [];
}

export function isRevealed(v: HostView, answerId: string): boolean {
  return v.round?.reveals.some((r) => r.answerId === answerId) ?? false;
}

export interface Candidate {
  answerId: string;
  revealed: boolean;
}

/**
 * Lösung, die `R` als richtig wertet: exakter Treffer (noch verdeckt), sonst der beste noch verdeckte Vorschlag.
 * Aufgedeckt-Status kommt aus dem aktuellen Zustand (der Abgleich kann älter sein). `null` → Lösungssuche.
 */
export function judgeCandidate(v: HostView, attemptId: string): Candidate | null {
  const m = v.pendingMatch[attemptId];
  if (!m) return null;
  if (m.exact && !isRevealed(v, m.exact.answerId)) return { answerId: m.exact.answerId, revealed: false };
  const s = m.suggestions.find((x) => !isRevealed(v, x.answerId));
  return s ? { answerId: s.answerId, revealed: false } : null;
}

/** Lösung für „schon genannt“: exakter oder vorgeschlagener Treffer, der bereits aufgedeckt ist. */
export function duplicateCandidate(v: HostView, attemptId: string): Candidate | null {
  const m = v.pendingMatch[attemptId];
  if (!m) return null;
  if (m.exact && isRevealed(v, m.exact.answerId)) return { answerId: m.exact.answerId, revealed: true };
  const s = m.suggestions.find((x) => isRevealed(v, x.answerId));
  return s ? { answerId: s.answerId, revealed: true } : null;
}

const allowed = (type: string, phase: Phase) => isAllowed(type, phase, 'host');

/** Beschriftung der zuletzt rückgängig machbaren Aktion (aus Stapel und Zustand abgeleitet). */
export function undoLabel(v: HostView): { key: string; args: Record<string, string | number> } | null {
  const type = v.lastUndoable;
  if (!type) return null;
  const sideName = (id: string | null | undefined) => sideOf(v, id)?.name ?? '';
  const b = v.round?.bidding;
  const lastBid = b?.history.filter((h) => h.amount !== null).at(-1);
  const lastPass = b?.history.filter((h) => h.amount === null && h.source === 'host').at(-1);
  const p = v.round?.proving;
  const judged = p?.attempts.find((a) => a.id === p.lastJudgedAttemptId);
  switch (type) {
    case 'bid.place':
      if (lastBid?.amount != null)
        return {
          key: 'control.undoOf.bid',
          args: { amount: lastBid.amount, side: sideName(lastBid.sideId) },
        };
      break;
    case 'bid.pass':
      if (lastPass) return { key: 'control.undoOf.pass', args: { side: sideName(lastPass.sideId) } };
      break;
    case 'bid.award':
      if (b?.highBid != null)
        return { key: 'control.undoOf.award', args: { amount: b.highBid, side: sideName(b.highSideId) } };
      break;
    case 'proof.judge':
    case 'proof.record':
      if (judged && type === 'proof.judge')
        return { key: `control.undoOf.verdict.${judged.verdict}`, args: { text: judged.text } };
      if (type === 'proof.record') {
        const rec = p?.attempts.filter((a) => a.source === 'host').at(-1);
        if (rec) return { key: 'control.undoOf.record', args: { text: rec.text } };
      }
      break;
    default:
      break;
  }
  return { key: `control.undoOf.cmd.${type.replaceAll('.', '_')}`, args: {} };
}

/**
 * Reine Ableitung der Ablauf-, Timer- und Spielaktionen aus Phase und Übergangstabelle. Gebote und Urteile haben
 * eigene Pulte (BidDesk, ProofDesk); höchstens eine Primäraktion je Phase (Kürzel `N`).
 */
export function availableActions(v: HostView): ControlAction[] {
  const phase = v.phase;
  const out: ControlAction[] = [];
  const flow = (id: string, command: Command, extra: Partial<ControlAction> = {}) => {
    out.push({ id, command, labelKey: `control.a.${id}`, tone: 'secondary', group: 'flow', ...extra });
  };
  const primary = { primary: true, tone: 'primary', shortcut: 'N' } as const;
  const r = v.round;

  switch (phase) {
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
    case 'bidding':
      flow(
        'bidding.close',
        { type: 'bidding.close' },
        { ...primary, inDesk: true, disabled: r?.bidding?.highBid == null },
      );
      break;
    case 'round_resolution': {
      const q = currentQuestion(v);
      flow('standings.show', { type: 'standings.show' }, primary);
      flow(
        'reveal.all',
        { type: 'reveal.all' },
        { disabled: !q || q.answers.every((a) => isRevealed(v, a.id)) },
      );
      flow('round.repeat', { type: 'round.repeat' }, { confirm: true });
      break;
    }
    case 'standings': {
      const last = v.roundsPlayed >= Math.min(v.config.rounds, v.questions.length);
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

  if (allowed('round.end', phase)) flow('round.end', { type: 'round.end' }, { confirm: true });

  if (TIMED.includes(phase) && v.timer && v.timer.durationMs !== null && !v.timer.expired) {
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
  game('game.pause');
  game('game.end', { confirm: true, tone: 'danger' });
  game('game.abort', { confirm: true, tone: 'danger' });

  if (allowed('undo', phase) || phase === 'paused') {
    const label = undoLabel(v);
    out.push({
      id: 'undo',
      command: { type: 'undo' },
      labelKey: 'control.a.undo',
      detail: label ?? undefined,
      shortcut: 'Z',
      tone: 'secondary',
      group: 'undo',
      disabled: v.undoAvailable === 0 || phase === 'paused',
    });
  }
  return out;
}
