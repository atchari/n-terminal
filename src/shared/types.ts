// Types shared by the main, preload and renderer processes.

export type ShellKind = 'pwsh' | 'powershell' | 'cmd' | 'wsl';
export type RendererKind = 'auto' | 'webgl' | 'dom';

export interface Project {
  id: string;
  name: string;
  path: string;
  color?: string;
  collapsed: boolean;
  order: number;
}

export interface TabState {
  id: string;
  projectId: string | null;
  title: string;
  /** True when the user renamed the tab (title is then not updated automatically). */
  renamed?: boolean;
  /** Last known working directory (tracked via OSC 9;9 / OSC 7); restored on restart. */
  cwd: string;
  shell: ShellKind;
  color?: string;
  pinned: boolean;
  startupCommand?: string;
  order: number;
}

export interface AppSettings {
  defaultShell: ShellKind;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  renderer: RendererKind;
  /**
   * Use the conpty.dll bundled with node-pty instead of the one shipped with Windows.
   * Mirrors VS Code's `terminal.integrated.windowsUseConptyDll` (default true).
   */
  useConptyDll: boolean;
}

export interface AppConfig {
  version: 1;
  projects: Project[];
  /** Terminals of projects (always) and pinned ungrouped tabs (Phase 3). */
  tabs: TabState[];
  /** Tab that was active when the app was closed. */
  activeTabId?: string;
  settings: AppSettings;
}

/** Mirrors VS Code's IProcessReadyWindowsPty. */
export interface WindowsPtyInfo {
  backend: 'conpty';
  buildNumber: number;
}

export interface PtyCreateOptions {
  cwd?: string;
  shell?: ShellKind;
  cols: number;
  rows: number;
}

export interface PtyCreateResult {
  sessionId: string;
  /** The directory the shell was actually started in. */
  cwd: string;
  windowsPty: WindowsPtyInfo | undefined;
  /** Whether the bundled conpty.dll is in use (VS Code enables reflowCursorLine for it). */
  useConptyDll: boolean;
}

export interface VersionInfo {
  electron: string;
  chrome: string;
  node: string;
  nodePty: string;
  windowsBuild: number;
}

// VS Code: DEFAULT_LINE_HEIGHT = isLinux ? 1.1 : 1, editor font on Windows = Consolas, 'Courier New', monospace.
export const DEFAULT_SETTINGS: AppSettings = {
  defaultShell: 'pwsh',
  fontFamily: "Consolas, 'Courier New', monospace",
  fontSize: 14,
  lineHeight: 1,
  renderer: 'auto',
  useConptyDll: true,
};

export const DEFAULT_CONFIG: AppConfig = {
  version: 1,
  projects: [],
  tabs: [],
  settings: DEFAULT_SETTINGS,
};

/** VS Code FlowControlConstants. */
export const FlowControl = {
  HighWatermarkChars: 100000,
  LowWatermarkChars: 5000,
  CharCountAckSize: 5000,
} as const;

export const IpcChannel = {
  PtyCreate: 'pty:create',
  PtyWrite: 'pty:write',
  PtyResize: 'pty:resize',
  PtyKill: 'pty:kill',
  PtyAck: 'pty:ack',
  PtyData: 'pty:data',
  PtyExit: 'pty:exit',
  ConfigLoad: 'config:load',
  ConfigSave: 'config:save',
  DialogPickFolder: 'dialog:pickFolder',
  AppVersions: 'app:versions',
  ClipboardRead: 'clipboard:readText',
  ClipboardWrite: 'clipboard:writeText',
} as const;
