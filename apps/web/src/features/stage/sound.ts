import type { PublicView } from '@bidrix/game-engine';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Soundeffekte der Bühne: eigene WebAudio-Synthese, keine Dateien (rechtlich unbedenklich, offline).
 * Der AudioContext entsteht erst in `enable()`, also im Klick-Handler – vorher ist nichts zu hören.
 */
export type Cue = 'reveal' | 'wrong' | 'bid' | 'winner';

interface Tone {
  freq: number;
  at: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
}

const CUES: Record<Cue, Tone[]> = {
  // Zwei helle Töne aufwärts: ein Schild klappt um.
  reveal: [
    { freq: 784, at: 0, dur: 0.14, type: 'triangle', gain: 0.5 },
    { freq: 1175, at: 0.09, dur: 0.22, type: 'triangle', gain: 0.45 },
  ],
  // Tiefer, gedämpfter Doppelton.
  wrong: [
    { freq: 155, at: 0, dur: 0.32, type: 'square', gain: 0.22 },
    { freq: 147, at: 0, dur: 0.32, type: 'square', gain: 0.22 },
  ],
  // Kurzer Aufwärtsschlag: neues Höchstgebot.
  bid: [
    { freq: 523, at: 0, dur: 0.08, type: 'sine', gain: 0.35 },
    { freq: 659, at: 0.06, dur: 0.1, type: 'sine', gain: 0.3 },
  ],
  winner: [
    { freq: 523, at: 0, dur: 0.16, type: 'triangle', gain: 0.45 },
    { freq: 659, at: 0.12, dur: 0.16, type: 'triangle', gain: 0.45 },
    { freq: 784, at: 0.24, dur: 0.16, type: 'triangle', gain: 0.45 },
    { freq: 1047, at: 0.36, dur: 0.6, type: 'triangle', gain: 0.5 },
  ],
};

type AudioCtor = new () => AudioContext;

function audioCtor(): AudioCtor | null {
  const g = globalThis as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

export class StageSound {
  #ctx: AudioContext | null = null;
  #on = false;

  get enabled(): boolean {
    return this.#on;
  }

  /** Nur aus einer Nutzeraktion aufrufen (Autoplay-Regeln der Browser). */
  enable(): boolean {
    const Ctor = audioCtor();
    if (!Ctor) return false;
    this.#ctx ??= new Ctor();
    void this.#ctx.resume();
    this.#on = true;
    return true;
  }

  disable(): void {
    this.#on = false;
    void this.#ctx?.suspend();
  }

  play(cue: Cue): void {
    const ctx = this.#ctx;
    if (!this.#on || !ctx) return;
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cue === 'wrong' ? 900 : 5000, now);
    filter.connect(ctx.destination);
    for (const tone of CUES[cue]) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      const start = now + tone.at;
      const peak = 0.25 * (tone.gain ?? 0.4);
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.freq, start);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(peak, start + 0.008);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + tone.dur);
      osc.connect(amp);
      amp.connect(filter);
      osc.start(start);
      osc.stop(start + tone.dur + 0.02);
    }
  }
}

/** Welche Töne ein Zustandswechsel auslöst – nur aus öffentlichen Feldern, höchstens einer je Wechsel. */
export function cuesBetween(prev: PublicView | null, next: PublicView): Cue[] {
  if (!prev || prev.gameId !== next.gameId) return [];
  if (next.phase === 'finished' && prev.phase !== 'finished') return ['winner'];
  if (next.revealed.length > prev.revealed.length) return ['reveal'];
  const a = next.proving;
  const b = prev.proving;
  if (a && b && a.sideId === b.sideId) {
    const negative = a.lastVerdict !== null && a.lastVerdict.verdict !== 'correct';
    const changed = JSON.stringify(a.lastVerdict) !== JSON.stringify(b.lastVerdict);
    if (a.strikes > b.strikes || (negative && changed)) return ['wrong'];
  }
  const nb = next.bidding?.highBid ?? null;
  const pb = prev.bidding?.highBid ?? null;
  if (nb !== null && (pb === null || nb > pb)) return ['bid'];
  return [];
}

/** Spielt Töne zu Zustandswechseln, sobald jemand den Ton per Klick eingeschaltet hat. */
export function useStageSound(view: PublicView | null) {
  const engine = useRef<StageSound | null>(null);
  const prev = useRef<PublicView | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!view) return;
    const cues = cuesBetween(prev.current, view);
    prev.current = view;
    for (const cue of cues) engine.current?.play(cue);
  }, [view]);

  const enable = useCallback(() => {
    engine.current ??= new StageSound();
    setEnabled(engine.current.enable());
  }, []);
  const disable = useCallback(() => {
    engine.current?.disable();
    setEnabled(false);
  }, []);
  return { enabled, enable, disable };
}
