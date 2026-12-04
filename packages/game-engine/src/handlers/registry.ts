import type { CommandOf, CommandType, Ctx, GameState } from '../types.ts';
import type { Out } from '../util.ts';

export type Handler<T extends CommandType> = (s: GameState, cmd: CommandOf<T>, ctx: Ctx, out: Out) => void;
export type Handlers = { [T in CommandType]?: Handler<T> };
