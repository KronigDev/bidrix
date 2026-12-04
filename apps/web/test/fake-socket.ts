import type { SocketLike } from '../src/lib/socket.ts';

type Fn = (...args: unknown[]) => void;

/** Steuerbarer Socket für Tests: Server-Ereignisse auslösen, ausgehende Emits mitschneiden und beantworten. */
export class FakeSocket implements SocketLike {
  handlers = new Map<string, Fn[]>();
  sent: { event: string; args: unknown[] }[] = [];
  active = true;
  disconnected = false;
  /** Antwortet automatisch auf ausgehende Emits; `undefined` = keine Antwort (Timeout). */
  reply: (event: string, payload: unknown) => unknown = () => undefined;

  on(event: string, fn: (...args: never[]) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn as unknown as Fn]);
  }
  emit(event: string, ...args: unknown[]): void {
    this.sent.push({ event, args });
    const cb = args.at(-1);
    if (typeof cb === 'function') {
      const payload = args.length > 1 ? args[0] : undefined;
      const r = this.reply(event, payload);
      if (r !== undefined)
        queueMicrotask(() => {
          (cb as Fn)(r);
        });
    }
  }
  disconnect(): void {
    this.disconnected = true;
  }
  /** Server → Client */
  fire(event: string, ...args: unknown[]): void {
    for (const fn of this.handlers.get(event) ?? []) fn(...args);
  }
  sentOf(event: string): unknown[][] {
    return this.sent.filter((s) => s.event === event).map((s) => s.args);
  }
}
