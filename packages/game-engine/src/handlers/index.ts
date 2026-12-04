import { lobbyHandlers } from './lobby.ts';
import type { Handlers } from './registry.ts';

// TODO(Task 4): roundHandlers (round.ts), timerHandlers (timer.ts), controlHandlers (control.ts) wieder eintragen,
//   sobald sie auf Seiten umgestellt sind.
// TODO(Task 7): resolutionHandlers (resolution.ts) und finish.ts wieder eintragen.
export const HANDLERS: Handlers = {
  ...lobbyHandlers,
};
