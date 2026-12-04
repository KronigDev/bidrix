import { controlHandlers } from './control.ts';
import { judgeHandlers } from './judge.ts';
import { lobbyHandlers } from './lobby.ts';
import type { Handlers } from './registry.ts';
import { resolutionHandlers } from './resolution.ts';
import { roundHandlers } from './round.ts';
import { timerHandlers } from './timer.ts';
import { turnHandlers } from './turn.ts';

export const HANDLERS: Handlers = {
  ...lobbyHandlers,
  ...roundHandlers,
  ...timerHandlers,
  ...turnHandlers,
  ...judgeHandlers,
  ...resolutionHandlers,
  ...controlHandlers,
};
