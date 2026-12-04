import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { IpcChannel } from '../shared/types';
import { MAX_EDIT_BYTES } from '../shared/types';
import type { PtyCreateOptions, ShellKind, VersionInfo } from '../shared/types';
import { getWindowsBuildNumber, PtyManager } from './pty-manager';
import { assertInProject, DirWatchers, listDir, readTextFile, writeTextFile } from './fs-service';
import {
  assertRepoPaths,
  gitCommit,
  gitDiff,
  gitFetch,
  gitPull,
  gitPush,
  gitStage,
  gitStageAll,
  gitStatus,
  gitSync,
  gitUnstage,
  repoRoot,
} from './git-service';
import { normalizeHex, readPeacockColor, writePeacockColor } from './peacock';
import { getProjectRoots } from './store';
import { runSmoke, SMOKE_PATH } from './smoke';
import { loadConfig, saveConfig } from './store';

let smokeStarted = false;

const SHELLS: readonly ShellKind[] = ['pwsh', 'powershell', 'cmd', 'wsl'];

function isDimension(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 10000;
}

function parseCreateOptions(raw: unknown): PtyCreateOptions {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Invalid pty.create payload');
  }
  const o = raw as Record<string, unknown>;
  if (!isDimension(o['cols']) || !isDimension(o['rows'])) {
    throw new Error('Invalid cols/rows');
  }
  const result: PtyCreateOptions = { cols: o['cols'], rows: o['rows'] };
  if (o['cwd'] !== undefined) {
    const cwd = o['cwd'];
    if (typeof cwd !== 'string' || !existsSync(cwd) || !statSync(cwd).isDirectory()) {
      throw new Error('cwd must be an existing directory');
    }
    result.cwd = cwd;
  }
  if (o['shell'] !== undefined) {
    if (!SHELLS.includes(o['shell'] as ShellKind)) {
      throw new Error('Invalid shell');
    }
    result.shell = o['shell'] as ShellKind;
  }
  return result;
}

function nodePtyVersion(): string {
  try {
    return (require('node-pty/package.json') as { version: string }).version;
  } catch {
    return 'unknown';
  }
}

export interface IpcServices {
  ptys: PtyManager;
  watchers: DirWatchers;
  /** Number of file tabs with unsaved changes, as last reported by the renderer. */
  dirtyCount(): number;
}

export function registerIpc(getWindow: () => BrowserWindow | undefined): IpcServices {
  const send = (channel: string, ...args: unknown[]): void => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  };

  const ptys = new PtyManager(
    {
      onData: (id, data) => send(IpcChannel.PtyData, id, data),
      onExit: (id, code) => send(IpcChannel.PtyExit, id, code),
    },
    () => app.getLocale(),
    app.getVersion(),
  );

  const requireSession = (id: unknown): string => {
    if (typeof id !== 'string' || !ptys.has(id)) {
      throw new Error('Unknown sessionId');
    }
    return id;
  };

  ipcMain.handle(IpcChannel.PtyCreate, async (_e, raw: unknown) => {
    const opts = parseCreateOptions(raw);
    const { settings } = await loadConfig();
    const win = getWindow();
    const result = await ptys.create(opts, settings.defaultShell, settings.useConptyDll, win?.getNativeWindowHandle());
    if (SMOKE_PATH && win && !smokeStarted) {
      smokeStarted = true;
      runSmoke(win, (d) => ptys.write(result.sessionId, d));
    }
    return result;
  });

  // Fire-and-forget channels: invalid payloads are dropped silently.
  ipcMain.on(IpcChannel.PtyWrite, (_e, id: unknown, data: unknown) => {
    if (typeof id === 'string' && ptys.has(id) && typeof data === 'string') {
      ptys.write(id, data);
    }
  });
  ipcMain.on(IpcChannel.PtyResize, (_e, id: unknown, cols: unknown, rows: unknown) => {
    if (typeof id === 'string' && ptys.has(id) && isDimension(cols) && isDimension(rows)) {
      ptys.resize(id, cols, rows);
    }
  });
  ipcMain.on(IpcChannel.PtyAck, (_e, id: unknown, count: unknown) => {
    if (typeof id === 'string' && ptys.has(id) && typeof count === 'number' && count > 0) {
      ptys.acknowledge(id, count);
    }
  });
  ipcMain.handle(IpcChannel.PtyKill, (_e, id: unknown) => {
    ptys.kill(requireSession(id));
  });

  ipcMain.handle(IpcChannel.ConfigLoad, () => loadConfig());
  ipcMain.handle(IpcChannel.ConfigSave, (_e, config: unknown) => saveConfig(config));

  ipcMain.handle(IpcChannel.DialogPickFolder, async () => {
    const win = getWindow();
    const opts: Electron.OpenDialogOptions = { properties: ['openDirectory'] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0];
  });

  ipcMain.handle(IpcChannel.ClipboardRead, () => clipboard.readText());
  ipcMain.handle(IpcChannel.ClipboardWrite, (_e, text: unknown) => {
    if (typeof text === 'string') {
      clipboard.writeText(text);
    }
  });

  // ---- Files (always limited to the sidebar's project folders) ----
  const watchers = new DirWatchers((dir, name) => send(IpcChannel.FsChanged, dir, name));
  ipcMain.handle(IpcChannel.ShellReveal, (_e, path: unknown) => {
    shell.showItemInFolder(assertInProject(path));
  });

  // ---- Git: the renderer names a project folder; main finds its repository ----
  const requireRepo = async (dir: unknown): Promise<string> => {
    const root = await repoRoot(assertInProject(dir));
    if (!root) {
      throw new Error('Not a git repository');
    }
    return root;
  };
  ipcMain.handle(IpcChannel.GitStatus, (_e, dir: unknown) => gitStatus(assertInProject(dir)));
  ipcMain.handle(IpcChannel.GitSync, (_e, dir: unknown) => gitSync(assertInProject(dir)));
  ipcMain.handle(IpcChannel.GitStage, async (_e, dir: unknown, paths: unknown) => {
    const root = await requireRepo(dir);
    return gitStage(root, assertRepoPaths(root, paths));
  });
  ipcMain.handle(IpcChannel.GitStageAll, async (_e, dir: unknown) => gitStageAll(await requireRepo(dir)));
  ipcMain.handle(IpcChannel.GitUnstage, async (_e, dir: unknown, paths: unknown) => {
    const root = await requireRepo(dir);
    return gitUnstage(root, paths === 'all' ? 'all' : assertRepoPaths(root, paths));
  });
  ipcMain.handle(IpcChannel.GitCommit, async (_e, dir: unknown, message: unknown) => {
    if (typeof message !== 'string' || !message.trim() || message.length > 100_000) {
      throw new Error('Commit message is required');
    }
    return gitCommit(await requireRepo(dir), message);
  });
  ipcMain.handle(IpcChannel.GitFetch, async (_e, dir: unknown) => gitFetch(await requireRepo(dir)));
  ipcMain.handle(IpcChannel.GitPull, async (_e, dir: unknown) => gitPull(await requireRepo(dir)));
  ipcMain.handle(IpcChannel.GitPush, async (_e, dir: unknown) => gitPush(await requireRepo(dir)));
  ipcMain.handle(IpcChannel.GitDiff, async (_e, dir: unknown, path: unknown, staged: unknown) => {
    const root = await requireRepo(dir);
    const [rel] = assertRepoPaths(root, [path]);
    return gitDiff(root, rel, staged === true);
  });

  ipcMain.handle(IpcChannel.PeacockWrite, async (_e, root: unknown, color: unknown) => {
    // Only the root folder of a project in the sidebar, and only a valid hex color (or null).
    const dir = assertInProject(root);
    if (!getProjectRoots().some((r) => r.toLowerCase().replace(/[\\/]+$/, '') === dir.toLowerCase().replace(/[\\/]+$/, ''))) {
      throw new Error('Not a project root');
    }
    if (color !== null && normalizeHex(color) === null) {
      throw new Error('Invalid color');
    }
    await writePeacockColor(dir, color === null ? null : (color as string));
  });
  ipcMain.handle(IpcChannel.PeacockColor, (_e, root: unknown) => readPeacockColor(assertInProject(root)));
  ipcMain.handle(IpcChannel.FsListDir, (_e, dir: unknown) => listDir(assertInProject(dir)));
  ipcMain.handle(IpcChannel.FsReadFile, (_e, path: unknown) => readTextFile(assertInProject(path)));
  ipcMain.handle(IpcChannel.FsWriteFile, (_e, path: unknown, content: unknown) => {
    if (typeof content !== 'string' || content.length > MAX_EDIT_BYTES * 2) {
      throw new Error('Invalid content');
    }
    return writeTextFile(assertInProject(path), content);
  });
  ipcMain.on(IpcChannel.FsWatchDir, (_e, dir: unknown) => {
    try {
      watchers.add(assertInProject(dir));
    } catch {
      // Ignore invalid paths.
    }
  });
  ipcMain.on(IpcChannel.FsUnwatchDir, (_e, dir: unknown) => {
    if (typeof dir === 'string') {
      watchers.remove(dir);
    }
  });

  let dirty = 0;
  ipcMain.on(IpcChannel.AppSetDirty, (_e, count: unknown) => {
    if (typeof count === 'number' && Number.isInteger(count) && count >= 0) {
      dirty = count;
    }
  });

  ipcMain.handle(IpcChannel.AppVersions, (): VersionInfo => ({
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    nodePty: nodePtyVersion(),
    windowsBuild: getWindowsBuildNumber(),
  }));

  return { ptys, watchers, dirtyCount: () => dirty };
}
