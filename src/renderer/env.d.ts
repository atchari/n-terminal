import type { ThaiTermApi } from '../shared/api';

declare global {
  /** Injected by electron.vite.config.ts. */
  const __XTERM_VERSION__: string;
  interface Window {
    readonly thaiterm: ThaiTermApi;
  }
}

export {};
