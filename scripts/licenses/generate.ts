/**
 * Erzeugt THIRD_PARTY_LICENSES.md aus dem tatsächlich installierten Abhängigkeitsbaum:
 * `pnpm run licenses` (bzw. `node scripts/licenses/generate.ts`; `pnpm licenses` allein ist ein pnpm-Befehl).
 * Vorher `pnpm install` ausführen.
 *
 * Grundlage ist `pnpm licenses list --prod --json --recursive` (alle Laufzeitabhängigkeiten aller Workspace-Pakete –
 * sie stecken im Docker-Image und im Frontend-Bundle). Dazu kommen wenige Build-Werkzeuge, deren Code oder Daten in
 * ausgelieferte Dateien eingehen (EXTRA). Lizenztexte werden aus den Paketen gelesen und nach Wortlaut gruppiert.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const OUT = root('THIRD_PARTY_LICENSES.md');

/** Nicht als Laufzeitabhängigkeit erfasst, aber in ausgelieferten Dateien enthalten. */
const EXTRA: { name: string; from: string; reason: string }[] = [
  {
    name: '@fontsource/bricolage-grotesque',
    from: '.',
    reason:
      'Bricolage Grotesque ExtraBold/SemiBold – Glyphen der Wortmarke und des Claims sind als Pfade in die Markenassets (`assets/brand/`) eingebettet',
  },
  {
    name: 'tailwindcss',
    from: 'apps/web',
    reason: 'Basis-Stile (Preflight) und Utility-CSS im ausgelieferten Stylesheet des Frontends',
  },
  {
    name: 'vite',
    from: 'apps/web',
    reason: 'Laufzeit-Hilfsfunktionen (z. B. Modul-Preload) im ausgelieferten Frontend-Bundle',
  },
];

/** Schriften: Paketname → angezeigter Name und Verwendung. */
const FONTS: Record<string, { family: string; use: string }> = {
  '@fontsource-variable/instrument-sans': {
    family: 'Instrument Sans',
    use: 'Fließtext und Bedienelemente',
  },
  '@fontsource-variable/bricolage-grotesque': {
    family: 'Bricolage Grotesque',
    use: 'Überschriften, Bühnenansicht, Gebote und große Zahlen',
  },
  '@fontsource-variable/jetbrains-mono': {
    family: 'JetBrains Mono',
    use: 'Raumcodes, Tokens, Zahlen in Tabellen',
  },
  '@fontsource/bricolage-grotesque': {
    family: 'Bricolage Grotesque',
    use: 'Wortmarke im Logo und Claim der Vorschaubilder (als Pfade)',
  },
};

interface PnpmEntry {
  name: string;
  versions: string[];
  paths: string[];
  license: string;
  homepage?: string;
}

interface Pkg {
  name: string;
  version: string;
  license: string;
  homepage: string;
  dir: string;
  extraReason?: string;
}

interface Manifest {
  version?: string;
  license?: string | { type?: string };
  homepage?: string;
  repository?: string | { url?: string };
}

function pnpmLicenses(): Record<string, PnpmEntry[]> {
  const args = ['licenses', 'list', '--prod', '--json', '--recursive'];
  const opts = { cwd: root('.'), encoding: 'utf8', maxBuffer: 1 << 28 } as const;
  // Unter `pnpm run licenses` zeigt npm_execpath auf genau das pnpm, das das Skript gestartet hat.
  const execPath = process.env.npm_execpath;
  const r = !execPath?.includes('pnpm')
    ? spawnSync('pnpm', args, { ...opts, shell: process.platform === 'win32' })
    : /\.[cm]?js$/u.test(execPath)
      ? spawnSync(process.execPath, [execPath, ...args], opts)
      : spawnSync(execPath, args, opts);
  if (r.status !== 0) throw new Error(`pnpm licenses list fehlgeschlagen:\n${r.stderr}`);
  return JSON.parse(r.stdout) as Record<string, PnpmEntry[]>;
}

function manifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
}

function homepageOf(m: Manifest, fallback = ''): string {
  if (m.homepage) return m.homepage;
  const repo = typeof m.repository === 'string' ? m.repository : m.repository?.url;
  if (!repo) return fallback;
  return repo
    .replace(/^git\+/u, '')
    .replace(/^git:\/\//u, 'https://')
    .replace(/\.git$/u, '')
    .replace(/^github:/u, 'https://github.com/');
}

function licenseOf(m: Manifest): string {
  return typeof m.license === 'string' ? m.license : (m.license?.type ?? 'UNKNOWN');
}

function collect(): Pkg[] {
  const out = new Map<string, Pkg>();
  for (const entries of Object.values(pnpmLicenses())) {
    for (const e of entries) {
      for (const dir of e.paths) {
        const m = manifest(dir);
        const version = m.version ?? e.versions[0] ?? '?';
        out.set(`${e.name}@${version}`, {
          name: e.name,
          version,
          license: e.license,
          homepage: homepageOf(m, e.homepage ?? ''),
          dir,
        });
      }
    }
  }
  for (const x of EXTRA) {
    const link = root(join(x.from, 'node_modules', x.name));
    if (!existsSync(link))
      throw new Error(`${x.name} nicht installiert (erwartet unter ${x.from}/node_modules)`);
    const dir = realpathSync(link);
    const m = manifest(dir);
    const version = m.version ?? '?';
    out.set(`${x.name}@${version}`, {
      name: x.name,
      version,
      license: licenseOf(m),
      homepage: homepageOf(m),
      dir,
      extraReason: x.reason,
    });
  }
  return [...out.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version),
  );
}

const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`, 'u');
const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/iu;

function licenseText(dir: string): string | null {
  const files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort();
  if (files.length === 0) return null;
  return files
    .map((f) =>
      readFileSync(join(dir, f), 'utf8')
        .replace(BOM, '')
        .replace(/\r\n?/gu, '\n')
        .replace(/[ \t]+$/gmu, '')
        .trim(),
    )
    .join('\n\n---\n\n');
}

const cell = (s: string) => s.replace(/[\\|]/gu, '\\$&');
const id = (p: Pkg) => `${p.name}@${p.version}`;

function render(pkgs: Pkg[]): string {
  const byLicense = new Map<string, number>();
  for (const p of pkgs) byLicense.set(p.license, (byLicense.get(p.license) ?? 0) + 1);
  const deps = pkgs.filter((p) => !p.extraReason);
  const extra = pkgs.filter((p) => p.extraReason);
  const fonts = pkgs.filter((p) => p.name in FONTS);

  const texts = new Map<string, { text: string; license: string; pkgs: Pkg[] }>();
  const missing: Pkg[] = [];
  for (const p of pkgs) {
    const text = licenseText(p.dir);
    if (text === null) {
      missing.push(p);
      continue;
    }
    const key = createHash('sha256').update(text).digest('hex');
    const group = texts.get(key) ?? { text, license: p.license, pkgs: [] };
    group.pkgs.push(p);
    texts.set(key, group);
  }
  const groups = [...texts.values()].sort(
    (a, b) =>
      a.license.localeCompare(b.license, 'en') || id(a.pkgs[0] as Pkg).localeCompare(id(b.pkgs[0] as Pkg)),
  );

  const lines: string[] = [
    '# Drittanbieter-Lizenzen',
    '',
    '<!-- Automatisch erzeugt mit `pnpm run licenses` (scripts/licenses/generate.ts). Nicht von Hand bearbeiten. -->',
    '',
    `Erzeugt am ${new Date().toISOString().slice(0, 10)} (UTC) mit \`pnpm run licenses\` aus dem installierten`,
    'Abhängigkeitsbaum; neu erzeugen, wenn sich Laufzeitabhängigkeiten ändern.',
    '',
    'Bidrix selbst steht unter der MIT-Lizenz (siehe `LICENSE`). Diese Datei listet die Komponenten Dritter, die in',
    'ausgelieferten Artefakten (Docker-Image, Frontend-Bundle, Logo-Dateien) enthalten sind, mit ihren Lizenztexten.',
    'Sie wird aus dem installierten Abhängigkeitsbaum erzeugt:',
    '',
    '- alle Laufzeitabhängigkeiten der Workspace-Pakete (`pnpm licenses list --prod --recursive`),',
    '- Build-Werkzeuge, deren Code oder Daten in ausgelieferte Dateien eingehen (Abschnitt „Zusätzlich erfasst“).',
    '',
    'Reine Entwicklungswerkzeuge (Tests, Linter, Compiler) werden nicht ausgeliefert und sind nicht aufgeführt.',
    'Docker-Basisimages (Node.js, Alpine Linux, PostgreSQL) bringen eigene Lizenzen mit – siehe `NOTICE.md`.',
    '',
    '## Übersicht',
    '',
    '| Lizenz | Pakete |',
    '| --- | --- |',
    ...[...byLicense.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'))
      .map(([l, n]) => `| ${cell(l)} | ${String(n)} |`),
    `| **Gesamt** | **${String(pkgs.length)}** |`,
    '',
    '## Schriften',
    '',
    'Alle Schriften werden lokal ausgeliefert; es werden keine externen Schriftdienste abgefragt.',
    '',
    '| Schrift | Paket | Version | Lizenz | Verwendung |',
    '| --- | --- | --- | --- | --- |',
    ...fonts.map((p) => {
      const f = FONTS[p.name];
      return `| ${f?.family ?? p.name} | \`${p.name}\` | ${p.version} | ${cell(p.license)} | ${f?.use ?? ''} |`;
    }),
    '',
    '## Laufzeitabhängigkeiten',
    '',
    '| Paket | Version | Lizenz | Projektseite |',
    '| --- | --- | --- | --- |',
    ...deps.map(
      (p) =>
        `| \`${p.name}\` | ${p.version} | ${cell(p.license)} | ${p.homepage ? `<${p.homepage}>` : '–'} |`,
    ),
    '',
    '## Zusätzlich erfasst',
    '',
    '| Paket | Version | Lizenz | Grund |',
    '| --- | --- | --- | --- |',
    ...extra.map((p) => `| \`${p.name}\` | ${p.version} | ${cell(p.license)} | ${p.extraReason ?? ''} |`),
    '',
  ];
  if (missing.length > 0) {
    lines.push(
      '## Pakete ohne beiliegende Lizenzdatei',
      '',
      'Diese Pakete enthalten keine Lizenzdatei; maßgeblich ist die in `package.json` angegebene Lizenz. Den',
      'Standardtext stellt die SPDX-Lizenzliste bereit.',
      '',
      '| Paket | Version | Lizenz | Lizenztext |',
      '| --- | --- | --- | --- |',
      ...missing.map(
        (p) =>
          `| \`${p.name}\` | ${p.version} | ${cell(p.license)} | <https://spdx.org/licenses/${encodeURIComponent(p.license)}.html> |`,
      ),
      '',
    );
  }
  lines.push('## Lizenztexte', '');
  for (const g of groups) {
    lines.push(
      `### ${g.license}: ${g.pkgs.map((p) => `\`${id(p)}\``).join(', ')}`,
      '',
      '````text',
      g.text,
      '````',
      '',
    );
  }
  return lines.join('\n');
}

const md = render(collect());
const options = (await resolveConfig(OUT)) ?? {};
writeFileSync(OUT, await format(md, { ...options, parser: 'markdown' }));
process.stdout.write(`THIRD_PARTY_LICENSES.md geschrieben.\n`);
