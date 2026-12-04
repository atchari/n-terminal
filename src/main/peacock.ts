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

type Token =
  | { kind: 'str'; start: number; end: number; text: string }
  | { kind: 'punct'; ch: string; start: number; end: number }
  | { kind: 'lit'; start: number; end: number };

/** Tokens of a JSONC document, skipping whitespace and comments. */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') {
        i++;
      }
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (ch === '"') {
      const start = i;
      i++;
      while (i < text.length && text[i] !== '"') {
        i += text[i] === '\\' ? 2 : 1;
      }
      i++;
      let value = '';
      try {
        value = JSON.parse(text.slice(start, i)) as string;
      } catch {
        // keep raw-ish
      }
      tokens.push({ kind: 'str', start, end: i, text: value });
    } else if ('{}[]:,'.includes(ch)) {
      tokens.push({ kind: 'punct', ch, start: i, end: i + 1 });
      i++;
    } else if (/\s/.test(ch)) {
      i++;
    } else {
      const start = i;
      while (i < text.length && !/[\s{}[\]:,"/]/.test(text[i])) {
        i++;
      }
      tokens.push({ kind: 'lit', start, end: i });
    }
  }
  return tokens;
}

/**
 * Set a top-level string property in a JSONC object, editing only that spot so comments,
 * formatting and every other setting stay exactly as they were.
 */
export function setTopLevelString(text: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const literal = JSON.stringify(value);
  const tokens = tokenize(text);
  if (tokens.length === 0) {
    return `{${eol}  ${JSON.stringify(key)}: ${literal}${eol}}${eol}`;
  }
  const first = tokens[0];
  if (first.kind !== 'punct' || first.ch !== '{') {
    throw new Error('settings.json is not a JSON object');
  }
  let depth = 0;
  let closeIndex = -1;
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.kind === 'punct' && (tok.ch === '{' || tok.ch === '[')) {
      depth++;
    } else if (tok.kind === 'punct' && (tok.ch === '}' || tok.ch === ']')) {
      depth--;
      if (depth === 0) {
        closeIndex = t;
        break;
      }
    } else if (depth === 1 && tok.kind === 'str') {
      const colon = tokens[t + 1];
      const val = tokens[t + 2];
      if (colon?.kind === 'punct' && colon.ch === ':' && tok.text === key && val && val.kind !== 'punct') {
        // Existing key with a scalar value: replace just the value.
        return text.slice(0, val.start) + literal + text.slice(val.end);
      }
    }
  }
  if (closeIndex < 0) {
    throw new Error('settings.json is not valid JSON');
  }
  // Indent like the first member, or two spaces.
  const firstKey = tokens.find((tk, idx) => idx > 0 && tk.kind === 'str');
  let indent = '  ';
  if (firstKey) {
    const lineStart = text.lastIndexOf('\n', firstKey.start) + 1;
    const lead = text.slice(lineStart, firstKey.start);
    if (/^[ \t]*$/.test(lead)) {
      indent = lead;
    }
  }
  const member = `${indent}${JSON.stringify(key)}: ${literal}`;
  const prev = tokens[closeIndex - 1];
  const close = tokens[closeIndex];
  if (prev.kind === 'punct' && prev.ch === '{') {
    return `${text.slice(0, prev.end)}${eol}${member}${eol}${text.slice(close.start)}`;
  }
  const sep = prev.kind === 'punct' && prev.ch === ',' ? '' : ',';
  return `${text.slice(0, prev.end)}${sep}${eol}${member}${text.slice(prev.end)}`;
}

/**
 * Write the project color as Peacock's "peacock.color" (creating .vscode/settings.json if
 * needed). Peacock itself listens for this setting and recomputes VS Code's colors from it.
 * `null` writes an empty string, which makes Peacock remove its colors.
 */
export async function writePeacockColor(projectRoot: string, color: string | null): Promise<void> {
  const dir = join(projectRoot, '.vscode');
  const file = join(dir, 'settings.json');
  let text = '';
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    await fs.mkdir(dir, { recursive: true });
  }
  const bom = text.startsWith('\uFEFF');
  const body = bom ? text.slice(1) : text;
  const next = setTopLevelString(body, 'peacock.color', color ? normalizeHex(color) ?? '' : '');
  await fs.writeFile(file, (bom ? '\uFEFF' : '') + next, 'utf8');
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
