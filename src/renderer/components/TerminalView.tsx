import { useEffect, useRef } from 'react';
import type { AppSettings, ShellKind } from '../../shared/types';
import { createXterm } from '../lib/xterm-setup';
import type { ActiveRenderer } from '../lib/xterm-setup';
import { ackData, attachSession } from '../lib/pty-bus';

export interface TerminalStatus {
  renderer: ActiveRenderer;
  cols: number;
  rows: number;
  useConptyDll: boolean | undefined;
  exited: number | undefined;
}

interface Props {
  settings: AppSettings;
  cwd?: string;
  shell?: ShellKind;
  visible: boolean;
  onStatus?: (s: TerminalStatus) => void;
}

function killQuietly(id: string): void {
  // The session may already have exited on its own.
  window.nterm.pty.kill(id).catch(() => undefined);
}

/** One xterm + one PTY. Kept mounted while hidden; refit when it becomes visible again. */
export function TerminalView({ settings, cwd, shell, visible, onStatus }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<(() => void) | undefined>(undefined);
  const statusRef = useRef(onStatus);
  useEffect(() => {
    statusRef.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const handle = createXterm(settings);
    const { term } = handle;
    const status: TerminalStatus = {
      renderer: 'dom',
      cols: term.cols,
      rows: term.rows,
      useConptyDll: undefined,
      exited: undefined,
    };
    const emit = (): void => statusRef.current?.({ ...status, cols: term.cols, rows: term.rows });

    let disposed = false;
    let sessionId: string | undefined;
    let detach: (() => void) | undefined;

    handle.onRendererChange((r) => {
      status.renderer = r;
      emit();
    });
    handle.open(container);
    status.renderer = handle.activeRenderer;

    const doFit = (): void => {
      if (container.clientWidth === 0 || container.clientHeight === 0) {
        return;
      }
      try {
        handle.fit.fit();
      } catch {
        // Not laid out yet.
      }
    };
    fitRef.current = doFit;
    doFit();

    term.onResize(({ cols, rows }) => {
      status.cols = cols;
      status.rows = rows;
      emit();
      if (sessionId) {
        window.nterm.pty.resize(sessionId, cols, rows);
      }
    });

    // Copy/paste: Ctrl+Shift+C / Ctrl+Shift+V. Ctrl+C copies only when there is a selection;
    // otherwise it goes to the PTY as ^C (SIGINT).
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') {
        return true;
      }
      const key = ev.key.toLowerCase();
      if (ev.ctrlKey && !ev.altKey && key === 'c' && (ev.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) {
          void window.nterm.clipboard.writeText(term.getSelection());
          term.clearSelection();
        }
        ev.preventDefault();
        return false;
      }
      if (ev.ctrlKey && ev.shiftKey && !ev.altKey && key === 'v') {
        void window.nterm.clipboard.readText().then((text) => {
          if (text) {
            term.paste(text);
          }
        });
        ev.preventDefault();
        return false;
      }
      return true;
    });

    term.onData((data) => {
      if (sessionId) {
        window.nterm.pty.write(sessionId, data);
      }
    });
    term.onBinary((data) => {
      if (sessionId) {
        window.nterm.pty.write(sessionId, data);
      }
    });

    void window.nterm.pty
      .create({ cwd, shell, cols: Math.max(1, term.cols), rows: Math.max(1, term.rows) })
      .then((res) => {
        if (disposed) {
          killQuietly(res.sessionId);
          return;
        }
        const id = res.sessionId;
        sessionId = id;
        status.useConptyDll = res.useConptyDll;
        handle.onProcessReady(res.windowsPty, res.useConptyDll, (d) => window.nterm.pty.write(id, d));
        detach = attachSession(
          id,
          (data) => term.write(data, () => ackData(id, data.length)),
          (code) => {
            status.exited = code;
            emit();
            term.write(`\r\n\x1b[90m[process exited with code ${code}]\x1b[0m\r\n`);
            sessionId = undefined;
          },
        );
        // Sync size in case it changed while spawning.
        window.nterm.pty.resize(id, term.cols, term.rows);
        emit();
      })
      .catch((e: unknown) => {
        term.write(`\x1b[31mFailed to start shell: ${String(e)}\x1b[0m\r\n`);
      });

    const ro = new ResizeObserver(() => doFit());
    ro.observe(container);
    term.focus();
    emit();

    return () => {
      disposed = true;
      ro.disconnect();
      detach?.();
      if (sessionId) {
        killQuietly(sessionId);
      }
      fitRef.current = undefined;
      handle.dispose();
    };
    // Re-create the terminal when settings change (Phase 0 debug switches).
  }, [settings, cwd, shell]);

  useEffect(() => {
    if (visible) {
      fitRef.current?.();
    }
  }, [visible]);

  return <div ref={containerRef} className="terminal-view" style={{ display: visible ? 'block' : 'none' }} />;
}
