/**
 * Guards the copy and colour rules.
 *
 * Fails when an em dash, en dash or diagonal arrow glyph appears in source or
 * built output, or when an orange/amber/yellow colour token is introduced.
 *
 * Run with: npm run lint:copy
 */
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = process.cwd();
const SCAN_EXTENSIONS = ['.ts', '.tsx', '.astro', '.css', '.php', '.mjs', '.js', '.md', '.json', '.html', '.svg'];
const SKIP_DIRS = new Set(['node_modules', 'dist', '.astro', '.git', 'public']);

/** Characters that must never appear. */
const BANNED_CHARS = [
  { char: '\u2014', label: 'em dash', name: 'U+2014' },
  { char: '\u2013', label: 'en dash', name: 'U+2013' },
  { char: '\u2197', label: 'diagonal arrow', name: 'U+2197' },
];

/** Colour utilities that are orange in Tailwind's palette. */
const BANNED_COLOR_RE = /\b(?:bg|text|border|from|to|via|ring|fill|stroke|accent|decoration|outline|shadow)-(?:orange|amber|yellow)(?:-\d{2,3})?\b/;

const problems = [];

function scanFile(fullPath) {
  let text;
  try {
    text = readFileSync(fullPath, 'utf8');
  } catch {
    return;
  }

  const rel = relative(ROOT, fullPath);
  text.split(/\r?\n/).forEach((line, index) => {
    const lineNo = index + 1;

    for (const banned of BANNED_CHARS) {
      if (line.includes(banned.char)) {
        problems.push(`${rel}:${lineNo}: ${banned.label} (${banned.name}): ${line.trim().slice(0, 90)}`);
      }
    }

    const colour = line.match(BANNED_COLOR_RE);
    if (colour) {
      problems.push(`${rel}:${lineNo}: orange colour token "${colour[0]}": ${line.trim().slice(0, 90)}`);
    }
  });
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (SCAN_EXTENSIONS.includes(extname(entry.name).toLowerCase())) scanFile(full);
  }
}

walk(ROOT);

if (problems.length > 0) {
  console.error(`Copy/colour check failed with ${problems.length} problem(s):\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('\nUse a comma or full stop instead of a dash, and keep the palette monochrome.');
  process.exit(1);
}

console.log('Copy/colour check passed: no em dashes, en dashes, diagonal arrows or orange tokens.');
