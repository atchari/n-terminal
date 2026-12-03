import type { AppConfig, DirEntry, PtyCreateOptions, PtyCreateResult, ReadFileResult, VersionInfo } from './types';

export type Unsubscribe = () => void;

/** The only surface the renderer can use; exposed by the preload script as `window.nterm`. */
export interface NTermApi {
  pty: {
    create(opts: PtyCreateOptions): Promise<PtyCreateResult>;
    write(sessionId: string, data: string): void;
    resize(sessionId: string, cols: number, rows: number): void;
    /** Acknowledge chars written to xterm (flow control, like VS Code). */
    ack(sessionId: string, charCount: number): void;
    kill(sessionId: string): Promise<void>;
    onData(cb: (sessionId: string, data: string) => void): Unsubscribe;
    onExit(cb: (sessionId: string, exitCode: number) => void): Unsubscribe;
  };
  config: {
    load(): Promise<AppConfig>;
    save(config: AppConfig): Promise<void>;
  };
  dialog: {
    pickFolder(): Promise<string | null>;
  };
  app: {
    versions(): Promise<VersionInfo>;
    /** Tell main how many files have unsaved changes (it asks before closing the window). */
    setDirtyCount(count: number): void;
  };
  project: {
    /** VS Code Peacock color from <root>/.vscode/settings.json (read-only), or null. */
    peacockColor(root: string): Promise<string | null>;
  };
  /** File access, limited by main to the sidebar's project folders. */
  fs: {
    listDir(dir: string): Promise<DirEntry[]>;
    readFile(path: string): Promise<ReadFileResult>;
    /** Returns the new mtime. */
    writeFile(path: string, content: string): Promise<number>;
    watchDir(dir: string): void;
    unwatchDir(dir: string): void;
    /** Something in a watched folder changed; name is the entry, or null if unknown. */
    onChanged(cb: (dir: string, name: string | null) => void): Unsubscribe;
  };
  /** Clipboard goes through main: navigator.clipboard.readText is blocked in the sandboxed renderer. */
  clipboard: {
    readText(): Promise<string>;
    writeText(text: string): Promise<void>;
  };
}
