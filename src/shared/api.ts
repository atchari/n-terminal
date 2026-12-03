import type { AppConfig, PtyCreateOptions, PtyCreateResult, VersionInfo } from './types';

export type Unsubscribe = () => void;

/** The only surface the renderer can use; exposed by the preload script as `window.thaiterm`. */
export interface ThaiTermApi {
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
  };
}
