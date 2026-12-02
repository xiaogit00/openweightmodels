import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Ticket 04: the Base/Challenger vocabulary was retired end to end. This guard
 * keeps it from creeping back into application code, browser tests or the
 * living docs. Historical ADRs (0001, 0008, 0009), the design_handoff_*
 * folders and the closed `.scratch/ui-redesign/` spec are deliberately outside
 * the scanned roots; see `.scratch/comparison-redesign/verification.md`.
 */

const root = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)));

const SCANNED_DIRECTORIES = ['apps/web/src', 'packages/core/src', 'e2e'];
const SCANNED_FILES = ['README.md', 'BACKEND.md', 'GLOSSARY.md'];
const TEXT_EXTENSIONS = new Set(['.ts', '.tsx', '.md', '.css', '.json', '.yml', '.yaml']);

const FORBIDDEN: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Challenger', pattern: /\bchallengers?\b/i },
  { label: 'Base model', pattern: /\bbase\s+model\b/i },
  { label: 'Base output', pattern: /\bbase\s+output\b/i },
  { label: 'Base response', pattern: /\bbase\s+response\b/i },
  { label: 'isBase', pattern: /\bisBase\b/ },
  { label: 'baseModelId', pattern: /\bbaseModelId\b/ },
  { label: 'baseSnippet', pattern: /\bbaseSnippet\b/ },
  { label: 'challengerSnippet', pattern: /\bchallengerSnippet\b/ },
  { label: 'MAX_CHALLENGERS', pattern: /\bMAX_CHALLENGERS\b/ },
  { label: 'addModelToComparison', pattern: /\baddModelToComparison\b/ },
];

/**
 * The only allowed mentions: the two suppression aliases in GLOSSARY.md. They
 * exist to stop writers reaching for the retired words, so the guard must not
 * count them as the words coming back.
 */
const ALLOWED_GLOSSARY_LINES = [
  /^_Avoid_: base output, base response/,
  /^_Avoid_: base model, source model/,
];

type FileHit = { file: string; line: number; label: string; text: string };

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

function scannedFiles(): string[] {
  const files = [...SCANNED_FILES];
  for (const directory of SCANNED_DIRECTORIES) {
    files.push(
      ...walk(path.join(root, directory)).map((file) => path.relative(root, file)),
    );
  }
  return files;
}

function hits(file: string): FileHit[] {
  const full = path.join(root, file);
  const text = readFileSync(full, 'utf8');
  const found: FileHit[] = [];
  text.split('\n').forEach((line, index) => {
    if (
      file === 'GLOSSARY.md' &&
      ALLOWED_GLOSSARY_LINES.some((pattern) => pattern.test(line))
    ) {
      return;
    }
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(line)) {
        found.push({ file, line: index + 1, label, text: line.trim() });
      }
    }
  });
  return found;
}

describe('retired Base/Challenger vocabulary', () => {
  it('does not appear in application code, browser tests or living docs', () => {
    const found = scannedFiles()
      .filter((file) => TEXT_EXTENSIONS.has(path.extname(file)))
      .flatMap(hits);

    expect(
      found,
      found
        .map((hit) => `${hit.file}:${hit.line} [${hit.label}] ${hit.text}`)
        .join('\n'),
    ).toEqual([]);
  });

  it('configures the Model cap as MAX_MODELS everywhere', () => {
    for (const file of [
      '.env.example',
      'docker-compose.yml',
      'infra/lib/foundation-stack.ts',
      'e2e/config.ts',
    ]) {
      const text = readFileSync(path.join(root, file), 'utf8');
      expect(text, `${file} should set MAX_MODELS`).toMatch(/MAX_MODELS/);
      expect(text, `${file} should not set MAX_CHALLENGERS`).not.toMatch(
        /MAX_CHALLENGERS/,
      );
    }
  });

  it('does not name a file or snapshot after Challenger', () => {
    const named = [
      ...walk(path.join(root, 'apps/web/src')),
      ...walk(path.join(root, 'packages/core/src')),
      ...walk(path.join(root, 'e2e')),
    ].filter((file) => /challenger/i.test(path.basename(file)));

    expect(named.map((file) => path.relative(root, file))).toEqual([]);
  });
});
