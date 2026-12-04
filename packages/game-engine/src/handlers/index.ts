import { biddingHandlers } from './bidding.ts';
import { controlHandlers } from './control.ts';
import { lobbyHandlers } from './lobby.ts';
import type { Handlers } from './registry.ts';
import { roundHandlers } from './round.ts';
import { timerHandlers } from './timer.ts';

// TODO(Task 6): Beweis-Handler eintragen.
// TODO(Task 7): resolutionHandlers (resolution.ts), `score.adjust` und `undo` wieder eintragen.
export const HANDLERS: Handlers = {
  ...lobbyHandlers,
  ...roundHandlers,
  ...timerHandlers,
  ...biddingHandlers,
  ...controlHandlers,
};
