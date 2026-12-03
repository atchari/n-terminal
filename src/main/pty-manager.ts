/*---------------------------------------------------------------------------------------------
 *  Portions Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See THIRD_PARTY_NOTICES.md.
 *
 *  Spawn options, kill/spawn throttling, data-flush-before-kill and flow-control constants are
 *  adapted from VS Code's src/vs/platform/terminal/node/terminalProcess.ts and
 *  src/vs/platform/terminal/common/terminalDataBuffering.ts (tag 1.148.0).
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { release } from 'node:os';
import { delimiter, join } from 'node:path';
import * as pty from 'node-pty';
import type { IPty, IWindowsPtyForkOptions } from 'node-pty';
import { FlowControl } from '../shared/types';
import type { PtyCreateOptions, PtyCreateResult, ShellKind, WindowsPtyInfo } from '../shared/types';
import { shellIntegration } from './shell-integration';

/** VS Code ShutdownConstants. */
const enum ShutdownConstants {
  /** ms of silence after exit is queued before kill() is actually called. */
  DataFlushTimeout = 250,
  /** Maximum ms to wait for the data flush before force-killing. */
  MaximumShutdownTime = 5000,
}

/** VS Code terminalProcess Constants. */
const enum Constants {
  KillSpawnThrottleInterval = 250,
  KillSpawnSpacingDuration = 50,
}

/** VS Code TerminalDataBufferer default throttle (ms). */
const DATA_BUFFER_THROTTLE_MS = 5;

export interface PtyEvents {
  onData(sessionId: string, data: string): void;
  onExit(sessionId: string, exitCode: number): void;
}

interface Session {
  id: string;
  pty: IPty;
  useConptyDll: boolean;
  buffer: string[];
  flushTimer: NodeJS.Timeout | undefined;
  unacknowledgedChars: number;
  paused: boolean;
  closeTimer: NodeJS.Timeout | undefined;
  exitCode: number | undefined;
  exited: boolean;
}

let cachedBuildNumber: number | undefined;

/** Equivalent of VS Code's getWindowsBuildNumberSync(). */
export function getWindowsBuildNumber(): number {
  if (cachedBuildNumber === undefined) {
    const parts = /(\d+)\.(\d+)\.(\d+)/g.exec(release());
    cachedBuildNumber = parts ? parseInt(parts[3], 10) : 0;
  }
  return cachedBuildNumber;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function findOnPath(exe: string): string | undefined {
  const dirs = (process.env['PATH'] ?? '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, exe);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function resolveShell(kind: ShellKind): string {
  const systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  switch (kind) {
    case 'pwsh':
      return findOnPath('pwsh.exe') ?? resolveShell('powershell');
    case 'powershell':
      return join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    case 'cmd':
      return process.env['ComSpec'] ?? join(systemRoot, 'System32', 'cmd.exe');
    case 'wsl':
      return join(systemRoot, 'System32', 'wsl.exe');
  }
}

/** Mirrors VS Code's getLangEnvVariable() fallback logic for the common cases. */
function langFromLocale(locale: string): string {
  const parts = locale.split('-');
  if (parts.length >= 2) {
    return `${parts[0]}_${parts[1].toUpperCase()}.UTF-8`;
  }
  return 'en_US.UTF-8';
}

/**
 * Mirrors VS Code's addTerminalEnvironmentKeys(). TERM_PROGRAM is set to our own name rather than
 * 'vscode' so tools do not try to talk to a VS Code IDE integration that is not there.
 */
function buildEnv(locale: string, appVersion: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') {
      env[k] = v;
    }
  }
  // Variables injected by Electron/electron-vite that should not leak into the shell.
  delete env['ELECTRON_RUN_AS_NODE'];
  delete env['ELECTRON_RENDERER_URL'];
  delete env['ELECTRON_ENABLE_LOGGING'];
  env['TERM_PROGRAM'] = 'n-terminal';
  env['TERM_PROGRAM_VERSION'] = appVersion;
  const lang = env['LANG'];
  if (!lang || (lang.search(/\.UTF-8$/) === -1 && lang.search(/\.utf8$/) === -1 && lang.search(/\.euc.+/) === -1)) {
    env['LANG'] = langFromLocale(locale);
  }
  env['COLORTERM'] = 'truecolor';
  return env;
}

export class PtyManager {
  private readonly sessions = new Map<string, Session>();
  private static lastKillOrStart = 0;

  constructor(
    private readonly events: PtyEvents,
    private readonly getLocale: () => string,
    private readonly appVersion: string,
  ) {}

  has(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  getWindowsPty(): WindowsPtyInfo | undefined {
    return process.platform === 'win32' ? { backend: 'conpty', buildNumber: getWindowsBuildNumber() } : undefined;
  }

  async create(
    opts: PtyCreateOptions,
    defaultShell: ShellKind,
    useConptyDllSetting: boolean,
    parentWindowHandle?: Buffer,
  ): Promise<PtyCreateResult> {
    const cwd = opts.cwd ?? process.env['USERPROFILE'] ?? process.cwd();
    if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
      throw new Error(`cwd is not a directory: ${cwd}`);
    }
    const kind = opts.shell ?? defaultShell;
    const shell = resolveShell(kind);
    const isPowerShell = /(?:^|[\\/])(?:pwsh|powershell)\.exe$/i.test(shell);
    const launch = shellIntegration(kind, isPowerShell, buildEnv(this.getLocale(), this.appVersion));
    const useConpty = process.platform === 'win32' && getWindowsBuildNumber() >= 18309;
    const useConptyDll = useConpty && useConptyDllSetting;
    const ptyOptions: IWindowsPtyForkOptions = {
      // VS Code uses the executable basename as the name on Windows.
      name: shell.split(/[\\/]/).pop() ?? 'xterm-256color',
      cwd,
      env: launch.env,
      cols: Math.max(1, Math.floor(opts.cols)),
      rows: Math.max(1, Math.floor(opts.rows)),
      useConpty,
      useConptyDll,
      // VS Code only sets this when there is initialText; we never have any.
      conptyInheritCursor: false,
    };

    await this.throttleKillSpawn(useConpty, useConptyDll);
    const proc = pty.spawn(shell, launch.args, ptyOptions);
    // node-pty only launches the shell after spawn() returns, so this is sent before it starts.
    // Makes console dialogs (e.g. sign-in prompts) appear in front of our window (conpty.dll only).
    if (useConptyDll && parentWindowHandle) {
      try {
        proc.setParentWindow?.(parentWindowHandle);
      } catch {
        // Never let this fail the launch.
      }
    }
    const id = randomUUID();
    const session: Session = {
      id,
      pty: proc,
      useConptyDll,
      buffer: [],
      flushTimer: undefined,
      unacknowledgedChars: 0,
      paused: false,
      closeTimer: undefined,
      exitCode: undefined,
      exited: false,
    };
    this.sessions.set(id, session);

    proc.onData((data) => {
      // Flow control (VS Code terminalProcess.ts)
      session.unacknowledgedChars += data.length;
      if (!session.paused && session.unacknowledgedChars > FlowControl.HighWatermarkChars) {
        session.paused = true;
        proc.pause();
      }
      this.bufferData(session, data);
      // Keep pushing back the kill while data is still flowing.
      if (session.closeTimer) {
        this.queueProcessExit(session);
      }
    });
    proc.onExit((e) => {
      session.exitCode = e.exitCode;
      this.queueProcessExit(session);
    });

    return { sessionId: id, cwd, windowsPty: this.getWindowsPty(), useConptyDll };
  }

  write(sessionId: string, data: string): void {
    this.sessions.get(sessionId)?.pty.write(data);
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.exited) {
      return;
    }
    try {
      s.pty.resize(Math.max(1, Math.floor(cols)), Math.max(1, Math.floor(rows)));
    } catch {
      // The pty may already have exited.
    }
  }

  acknowledge(sessionId: string, charCount: number): void {
    const s = this.sessions.get(sessionId);
    if (!s) {
      return;
    }
    s.unacknowledgedChars = Math.max(s.unacknowledgedChars - charCount, 0);
    if (s.paused && s.unacknowledgedChars < FlowControl.LowWatermarkChars) {
      s.pty.resume();
      s.paused = false;
    }
  }

  /** Graceful shutdown like VS Code on Windows: flush data first, then kill. */
  kill(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.closeTimer) {
      return;
    }
    this.queueProcessExit(s);
    setTimeout(() => {
      if (s.closeTimer) {
        clearTimeout(s.closeTimer);
        s.closeTimer = undefined;
        void this.finalKill(s);
      }
    }, ShutdownConstants.MaximumShutdownTime);
  }

  /** Immediate kill of every session; used when the app quits. */
  killAll(): void {
    for (const s of this.sessions.values()) {
      if (s.flushTimer) {
        clearTimeout(s.flushTimer);
      }
      if (s.closeTimer) {
        clearTimeout(s.closeTimer);
      }
      try {
        s.pty.kill();
      } catch {
        // Already dead.
      }
    }
    this.sessions.clear();
  }

  private bufferData(s: Session, data: string): void {
    s.buffer.push(data);
    if (!s.flushTimer) {
      s.flushTimer = setTimeout(() => this.flush(s), DATA_BUFFER_THROTTLE_MS);
    }
  }

  private flush(s: Session): void {
    if (s.flushTimer) {
      clearTimeout(s.flushTimer);
      s.flushTimer = undefined;
    }
    if (s.buffer.length === 0) {
      return;
    }
    const data = s.buffer.join('');
    s.buffer.length = 0;
    this.events.onData(s.id, data);
  }

  private queueProcessExit(s: Session): void {
    if (s.closeTimer) {
      clearTimeout(s.closeTimer);
    }
    s.closeTimer = setTimeout(() => {
      s.closeTimer = undefined;
      void this.finalKill(s);
    }, ShutdownConstants.DataFlushTimeout);
  }

  private async finalKill(s: Session): Promise<void> {
    if (s.exited) {
      return;
    }
    s.exited = true;
    this.flush(s);
    try {
      await this.throttleKillSpawn(true, s.useConptyDll);
      s.pty.kill();
    } catch {
      // Already dead.
    }
    this.sessions.delete(s.id);
    this.events.onExit(s.id, s.exitCode ?? 0);
  }

  private async throttleKillSpawn(useConpty: boolean, useConptyDll: boolean): Promise<void> {
    // Only throttle on Windows/conpty, and not when using conpty.dll (fixed there).
    if (process.platform !== 'win32' || !useConpty || useConptyDll) {
      return;
    }
    while (Date.now() - PtyManager.lastKillOrStart < Constants.KillSpawnThrottleInterval) {
      await wait(Constants.KillSpawnThrottleInterval - (Date.now() - PtyManager.lastKillOrStart) + Constants.KillSpawnSpacingDuration);
    }
    PtyManager.lastKillOrStart = Date.now();
  }
}
