import { promises as fs } from 'node:fs';
import { join } from 'node:path';

/**
 * Read-only support for the VS Code "Peacock" extension: it stores a workspace color as
 * `"peacock.color": "#rrggbb"` in `<project>/.vscode/settings.json`. We only read it — never
 * write — so VS Code / Peacock are unaffected.
 */

/** Removes // and /* *\/ comments and trailing commas (VS Code settings files are JSONC). */
export function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        i++;
      }
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        i++;
      }
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  // Trailing commas before } or ] (outside strings, which no longer contain comments).
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/** "#abc" / "#aabbcc" / "#aabbccdd" -> "#AABBCC"; anything else -> null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const v = value.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) {
    const [r, g, b] = m[1];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(v);
  return m ? `#${m[1]}`.toUpperCase() : null;
}

export async function readPeacockColor(projectRoot: string): Promise<string | null> {
  let text: string;
  try {
    text = await fs.readFile(join(projectRoot, '.vscode', 'settings.json'), 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(stripJsonc(text.replace(/^\uFEFF/, '')));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return normalizeHex((parsed as Record<string, unknown>)['peacock.color']);
    }
  } catch {
    // Malformed settings file: no color.
  }
  return null;
}
