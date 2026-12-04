import { biddingHandlers } from './bidding.ts';
import { controlHandlers } from './control.ts';
import { lobbyHandlers } from './lobby.ts';
import { provingHandlers } from './proving.ts';
import type { Handlers } from './registry.ts';
import { roundHandlers } from './round.ts';
import { timerHandlers } from './timer.ts';

// TODO(Task 7): resolutionHandlers (resolution.ts) und `score.adjust` wieder eintragen.
export const HANDLERS: Handlers = {
  ...lobbyHandlers,
  ...roundHandlers,
  ...timerHandlers,
  ...biddingHandlers,
  ...provingHandlers,
  ...controlHandlers,
};
