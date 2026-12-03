import { promises as fs, watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { MAX_EDIT_BYTES } from '../shared/types';
import type { DirEntry, ReadFileResult } from '../shared/types';
import { getProjectRoots } from './store';

/** Folders never listed in the tree. */
const HIDDEN_NAMES = new Set(['.git']);
const MAX_ENTRIES = 5000;
const WATCH_DEBOUNCE_MS = 80;

/**
 * Resolves `p` and checks that it lies inside one of the sidebar's project folders.
 * Every file operation from the renderer goes through this.
 */
export function assertInProject(p: unknown): string {
  if (typeof p !== 'string' || !isAbsolute(p) || p.length > 4096) {
    throw new Error('Invalid path');
  }
  const full = resolve(p);
  for (const root of getProjectRoots()) {
    const rel = relative(resolve(root), full);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
      return full;
    }
  }
  throw new Error('Path is outside the project folders');
}

export async function listDir(dir: string): Promise<DirEntry[]> {
  const items = await fs.readdir(dir, { withFileTypes: true });
  const entries: DirEntry[] = [];
  for (const it of items) {
    if (HIDDEN_NAMES.has(it.name)) {
      continue;
    }
    let isDir = it.isDirectory();
    if (it.isSymbolicLink()) {
      isDir = await fs
        .stat(join(dir, it.name))
        .then((s) => s.isDirectory())
        .catch(() => false);
    }
    entries.push({ name: it.name, path: join(dir, it.name), kind: isDir ? 'dir' : 'file' });
    if (entries.length >= MAX_ENTRIES) {
      break;
    }
  }
  // Folders first, then files; case-insensitive like Explorer / VS Code.
  return entries.sort((a, b) =>
    a.kind !== b.kind ? (a.kind === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
}

export async function readTextFile(path: string): Promise<ReadFileResult> {
  const stat = await fs.stat(path);
  if (stat.size > MAX_EDIT_BYTES) {
    return { kind: 'tooLarge', size: stat.size };
  }
  const buf = await fs.readFile(path);
  // NUL byte in the first 8 KB = binary (same heuristic as git / VS Code).
  if (buf.subarray(0, 8192).includes(0)) {
    return { kind: 'binary', size: stat.size };
  }
  return { kind: 'text', content: buf.toString('utf8'), mtimeMs: stat.mtimeMs };
}

/** Writes in place (keeps the file's identity, permissions and hard links). */
export async function writeTextFile(path: string, content: string): Promise<number> {
  await fs.writeFile(path, content, 'utf8');
  return (await fs.stat(path)).mtimeMs;
}

/**
 * Ref-counted directory watchers. Watching the parent folder (not the file itself) also catches
 * editors/tools that save by writing a temp file and renaming it over the original.
 */
export class DirWatchers {
  private readonly watchers = new Map<string, { watcher: FSWatcher; refs: number; timers: Map<string, NodeJS.Timeout> }>();

  constructor(private readonly onChange: (dir: string, name: string | null) => void) {}

  add(dir: string): void {
    const key = dir.toLowerCase();
    const existing = this.watchers.get(key);
    if (existing) {
      existing.refs++;
      return;
    }
    try {
      const timers = new Map<string, NodeJS.Timeout>();
      const watcher = watch(dir, { persistent: false }, (_event, filename) => {
        const name = filename ? filename.toString() : null;
        const tkey = name ?? '';
        const prev = timers.get(tkey);
        if (prev) {
          clearTimeout(prev);
        }
        timers.set(
          tkey,
          setTimeout(() => {
            timers.delete(tkey);
            this.onChange(dir, name);
          }, WATCH_DEBOUNCE_MS),
        );
      });
      watcher.on('error', () => this.drop(key));
      this.watchers.set(key, { watcher, refs: 1, timers });
    } catch {
      // Folder vanished or cannot be watched; the tree just won't auto-refresh.
    }
  }

  remove(dir: string): void {
    const key = dir.toLowerCase();
    const w = this.watchers.get(key);
    if (w && --w.refs <= 0) {
      this.drop(key);
    }
  }

  disposeAll(): void {
    for (const key of [...this.watchers.keys()]) {
      this.drop(key);
    }
  }

  private drop(key: string): void {
    const w = this.watchers.get(key);
    if (!w) {
      return;
    }
    for (const t of w.timers.values()) {
      clearTimeout(t);
    }
    w.watcher.close();
    this.watchers.delete(key);
  }
}
