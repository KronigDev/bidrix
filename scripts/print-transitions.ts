// Gibt die Übergangstabelle der Engine als Markdown aus (Quelle für docs/game-state-machine.md).
import { TRANSITIONS } from '../packages/game-engine/src/index.ts';

const rows = Object.entries(TRANSITIONS).map(
  ([k, r]) =>
    `| \`${k}\` | ${r.phases.map((p) => `\`${p}\``).join(', ')} | ${r.roles.join(', ')} | ${r.reversible ? 'ja' : 'nein'} |`,
);
console.log(
  ['| Kommando | Erlaubte Phasen | Rolle | Undo |', '| --- | --- | --- | --- |', ...rows].join('\n'),
);
