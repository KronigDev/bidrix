import { TRANSITIONS as TABLE, type TransitionCommandType, type TransitionRule } from '@bidrix/shared';
import type { CommandType } from './types.ts';

export type { TransitionRule };

/** Kompiliert nur, wenn die geteilte Tabelle genau die Kommandotypen der Engine abdeckt. */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _exact: Exact<TransitionCommandType, CommandType> = true;

/** Übergangstabelle (Daten in `@bidrix/shared`): welches Kommando in welcher Phase von welcher Rolle erlaubt ist. */
export const TRANSITIONS: Record<CommandType, TransitionRule> = TABLE;
