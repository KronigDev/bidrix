export interface ClockSample {
  sentAt: number;
  receivedAt: number;
  serverNow: number;
}

/** Offset Server − Client: Median über Proben, je Probe Mittelpunkt der Umlaufzeit (robust gegen Ausreißer). */
export function offsetFromSamples(samples: ClockSample[]): number {
  if (samples.length === 0) return 0;
  const offsets = samples.map((s) => s.serverNow - (s.sentAt + s.receivedAt) / 2).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  const median =
    offsets.length % 2 ? (offsets[mid] ?? 0) : ((offsets[mid - 1] ?? 0) + (offsets[mid] ?? 0)) / 2;
  return Math.round(median);
}
