import { controlHandlers } from './control.ts';
import { lobbyHandlers } from './lobby.ts';
import type { Handlers } from './registry.ts';
import { roundHandlers } from './round.ts';
import { timerHandlers } from './timer.ts';

// TODO(Task 5/6): Biet- und Beweis-Handler eintragen.
// TODO(Task 7): resolutionHandlers (resolution.ts), `score.adjust` und `undo` wieder eintragen.
export const HANDLERS: Handlers = {
  ...lobbyHandlers,
  ...roundHandlers,
  ...timerHandlers,
  ...controlHandlers,
};
