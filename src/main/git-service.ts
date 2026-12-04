import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { MAX_EDIT_BYTES } from '../shared/types';
import type { GitDiff, GitFileChange, GitResult, GitStatus, GitSync } from '../shared/types';

/**
 * Git support via the git CLI (no library). Runs git directly with execFile (no shell), so
 * arguments are never re-parsed. Commands per repository are queued so a background status
 * refresh never races a commit for .git/index.lock.
 */

const LOCAL_TIMEOUT_MS = 30_000;
const NETWORK_TIMEOUT_MS = 120_000;

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * @param interactive false for background work: Git Credential Manager must never pop up a
 *   sign-in window the user didn't ask for (the command just fails instead).
 */
function run(cwd: string, args: string[], timeout = LOCAL_TIMEOUT_MS, interactive = true): Promise<RunResult> {
  return new Promise((resolvePromise) => {
    execFile(
      'git',
      args,
      {
        cwd,
        timeout,
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'utf8',
        env: {
          ...process.env,
          // Never block on a terminal prompt; Git Credential Manager still shows its own window.
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: interactive ? 'auto' : 'never',
        },
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        const timedOut = error && 'killed' in error && error.killed;
        resolvePromise({
          code,
          stdout: String(stdout),
          stderr: timedOut ? `git ${args[0]} timed out` : String(stderr || (error ? error.message : '')),
        });
      },
    );
  });
}

const queues = new Map<string, Promise<unknown>>();

/** Run one git command at a time per repository. */
function queued<T>(repo: string, task: () => Promise<T>): Promise<T> {
  const key = repo.toLowerCase();
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(task, task);
  queues.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

/** Repo root (absolute, Windows separators) containing `dir`, or null if it isn't in a repository. */
export async function repoRoot(dir: string): Promise<string | null> {
  const r = await run(dir, ['rev-parse', '--show-toplevel']);
  return r.code === 0 && r.stdout.trim() ? resolve(r.stdout.trim()) : null;
}

/**
 * Repo-relative paths coming from the renderer: must stay inside the repository and must not
 * look like options. They are always passed after `--` as well.
 */
export function assertRepoPaths(root: string, paths: unknown): string[] {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 5000) {
    throw new Error('Invalid paths');
  }
  return paths.map((p) => {
    if (typeof p !== 'string' || !p || p.includes('\0') || isAbsolute(p) || p.startsWith('-')) {
      throw new Error('Invalid path');
    }
    const full = resolve(root, p);
    if (!full.toLowerCase().startsWith(resolve(root).toLowerCase())) {
      throw new Error('Path is outside the repository');
    }
    return p;
  });
}

function parseStatus(root: string, out: string): GitStatus {
  const status: GitStatus = { root, branch: null, upstream: null, ahead: 0, behind: 0, files: [] };
  const fields = out.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const line = fields[i];
    if (!line) {
      continue;
    }
    if (line.startsWith('# ')) {
      const [, key, ...rest] = line.split(' ');
      const value = rest.join(' ');
      if (key === 'branch.head') {
        status.branch = value === '(detached)' ? null : value;
      } else if (key === 'branch.upstream') {
        status.upstream = value;
      } else if (key === 'branch.ab') {
        const m = /\+(\d+) -(\d+)/.exec(value);
        if (m) {
          status.ahead = Number(m[1]);
          status.behind = Number(m[2]);
        }
      }
      continue;
    }
    const type = line[0];
    if (type === '?') {
      status.files.push({ path: line.slice(2), index: '.', worktree: '?', untracked: true, conflicted: false });
    } else if (type === '1' || type === '2' || type === 'u') {
      // 1 XY sub mH mI mW hH hI path | 2 XY ... Xscore path<NUL>orig | u XY sub m1 m2 m3 mW h1 h2 h3 path
      const parts = line.split(' ');
      const xy = parts[1];
      const pathStart = type === '1' ? 8 : type === '2' ? 9 : 10;
      const path = parts.slice(pathStart).join(' ');
      const change: GitFileChange = {
        path,
        index: xy[0],
        worktree: xy[1],
        untracked: false,
        conflicted: type === 'u',
      };
      if (type === '2') {
        change.origPath = fields[++i];
      }
      status.files.push(change);
    }
  }
  return status;
}

export async function gitStatus(dir: string): Promise<GitStatus | null> {
  const root = await repoRoot(dir);
  if (!root) {
    return null;
  }
  return queued(root, async () => {
    // --no-optional-locks: a background refresh must not take index.lock (VS Code does the same).
    const r = await run(root, [
      '--no-optional-locks',
      'status',
      '--porcelain=v2',
      '--branch',
      '-z',
      '--untracked-files=all',
    ]);
    if (r.code !== 0) {
      throw new Error(r.stderr.trim() || 'git status failed');
    }
    return parseStatus(root, r.stdout);
  });
}

function result(r: RunResult): GitResult {
  const output = `${r.stdout}${r.stderr}`.trim();
  return r.code === 0 ? { ok: true, output } : { ok: false, output: output || `git exited with code ${r.code}` };
}

export async function gitStage(root: string, paths: string[]): Promise<GitResult> {
  return queued(root, async () => result(await run(root, ['add', '-A', '--', ...paths])));
}

export async function gitStageAll(root: string): Promise<GitResult> {
  return queued(root, async () => result(await run(root, ['add', '-A'])));
}

export async function gitUnstage(root: string, paths: string[] | 'all'): Promise<GitResult> {
  return queued(root, async () => {
    const hasHead = (await run(root, ['rev-parse', '--verify', '-q', 'HEAD'])).code === 0;
    const targets = paths === 'all' ? ['.'] : paths;
    // Before the first commit there is no HEAD to restore from; just drop the paths from the index.
    const args = hasHead
      ? ['restore', '--staged', '--', ...targets]
      : ['rm', '--cached', '-r', '-q', '--', ...targets];
    return result(await run(root, args));
  });
}

export async function gitCommit(root: string, message: string): Promise<GitResult> {
  return queued(root, async () => result(await run(root, ['commit', '-m', message])));
}

/** How often the remote is fetched in the background (VS Code's git.autofetchPeriod default). */
const AUTO_FETCH_MS = 3 * 60_000;
const lastFetch = new Map<string, number>();
const markFetched = (root: string): void => void lastFetch.set(root.toLowerCase(), Date.now());

/**
 * Fetch the current branch's remote in the background when the last fetch is old enough, so
 * "behind" counts are known without pressing Fetch. Non-interactive and silent: failures (no
 * network, no credentials) are ignored and retried on the next period.
 */
function autoFetch(root: string): void {
  const key = root.toLowerCase();
  if (Date.now() - (lastFetch.get(key) ?? 0) < AUTO_FETCH_MS) {
    return;
  }
  lastFetch.set(key, Date.now());
  void queued(root, () => run(root, ['fetch'], NETWORK_TIMEOUT_MS, false));
}

/**
 * Local vs remote for a project, cheap enough to poll for every project in the sidebar (no
 * working-tree scan). Also kicks off a background fetch when one is due.
 */
export async function gitSync(dir: string): Promise<GitSync | null> {
  const root = await repoRoot(dir);
  if (!root) {
    return null;
  }
  const sync = await queued(root, async (): Promise<GitSync> => {
    const head = await run(root, ['symbolic-ref', '-q', '--short', 'HEAD']);
    const branch = head.code === 0 ? head.stdout.trim() || null : null;
    const hasRemote = (await run(root, ['remote'])).stdout.trim() !== '';
    const s: GitSync = { branch, upstream: null, ahead: 0, behind: 0, hasRemote };
    if (!branch) {
      return s;
    }
    const up = await run(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    if (up.code !== 0) {
      return s;
    }
    s.upstream = up.stdout.trim();
    const counts = await run(root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
    const m = /(\d+)\s+(\d+)/.exec(counts.stdout);
    if (m) {
      s.ahead = Number(m[1]);
      s.behind = Number(m[2]);
    }
    return s;
  });
  if (sync.upstream) {
    autoFetch(root);
  }
  return sync;
}

export async function gitFetch(root: string): Promise<GitResult> {
  markFetched(root);
  return queued(root, async () => result(await run(root, ['fetch', '--prune'], NETWORK_TIMEOUT_MS)));
}

export async function gitPull(root: string): Promise<GitResult> {
  markFetched(root);
  // Plain `git pull` so the user's pull.rebase / pull.ff settings apply, as in VS Code.
  return queued(root, async () => result(await run(root, ['pull'], NETWORK_TIMEOUT_MS)));
}

export async function gitPush(root: string): Promise<GitResult> {
  return queued(root, async () => {
    const upstream = await run(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    if (upstream.code === 0) {
      return result(await run(root, ['push'], NETWORK_TIMEOUT_MS));
    }
    // No upstream yet: publish the branch to the first remote (usually "origin").
    const remotes = (await run(root, ['remote'])).stdout.split(/\r?\n/).filter(Boolean);
    if (remotes.length === 0) {
      return { ok: false, output: 'This repository has no remote to push to.' };
    }
    const remote = remotes.includes('origin') ? 'origin' : remotes[0];
    return result(await run(root, ['push', '--set-upstream', remote, 'HEAD'], NETWORK_TIMEOUT_MS));
  });
}

async function showBlob(root: string, spec: string): Promise<string | null> {
  const r = await run(root, ['show', spec]);
  return r.code === 0 ? r.stdout : null;
}

const isBinary = (s: string): boolean => s.slice(0, 8192).includes('\0');

/**
 * Both sides of a change, as VS Code shows them:
 *  - staged:   HEAD  -> index
 *  - changes:  index -> working tree
 */
export async function gitDiff(root: string, relPath: string, staged: boolean): Promise<GitDiff> {
  return queued(root, async () => {
    const gitPath = relPath.replace(/\\/g, '/');
    let original: string;
    let modified: string;
    if (staged) {
      original = (await showBlob(root, `HEAD:${gitPath}`)) ?? '';
      modified = (await showBlob(root, `:${gitPath}`)) ?? '';
    } else {
      original = (await showBlob(root, `:${gitPath}`)) ?? (await showBlob(root, `HEAD:${gitPath}`)) ?? '';
      const full = join(root, relPath);
      const size = await fs
        .stat(full)
        .then((s) => s.size)
        .catch(() => -1);
      if (size > MAX_EDIT_BYTES) {
        return { kind: 'tooLarge' };
      }
      // -1 = deleted in the working tree
      modified = size < 0 ? '' : await fs.readFile(full, 'utf8').catch(() => '');
    }
    if (original.length > MAX_EDIT_BYTES || modified.length > MAX_EDIT_BYTES) {
      return { kind: 'tooLarge' };
    }
    if (isBinary(original) || isBinary(modified)) {
      return { kind: 'binary' };
    }
    // Line endings differ between the index (often LF) and the working tree (often CRLF on
    // Windows); compare the text, not the line terminators.
    const norm = (s: string): string => s.replace(/\r\n/g, '\n');
    return { kind: 'text', original: norm(original), modified: norm(modified) };
  });
}
