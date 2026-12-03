import { useCallback, useEffect, useState } from 'react';
import type { RendererKind, VersionInfo } from '../shared/types';
import { TerminalView } from './components/TerminalView';
import type { TerminalStatus } from './components/TerminalView';
import { useConfigStore } from './store/config-store';

/**
 * Phase 0: one window, one xterm, one shell — plus a status bar showing the versions and renderer
 * actually in use, with debug switches (renderer / lineHeight / conpty.dll) for the Thai tests.
 */
export function App() {
  const loaded = useConfigStore((s) => s.loaded);
  const settings = useConfigStore((s) => s.config.settings);
  const load = useConfigStore((s) => s.load);
  const updateSettings = useConfigStore((s) => s.updateSettings);
  const [versions, setVersions] = useState<VersionInfo | undefined>();
  const [status, setStatus] = useState<TerminalStatus | undefined>();

  useEffect(() => {
    void load();
    void window.thaiterm.app.versions().then(setVersions);
  }, [load]);

  const onStatus = useCallback((s: TerminalStatus) => setStatus(s), []);

  if (!loaded) {
    return null;
  }

  return (
    <div className="app">
      <main className="terminal-area">
        <TerminalView settings={settings} visible onStatus={onStatus} />
      </main>
      <footer className="status-bar">
        <span title="Renderer actually in use">
          renderer: <b>{status?.renderer ?? '…'}</b>
        </span>
        <span>
          {status ? `${status.cols}×${status.rows}` : ''}
        </span>
        <span>xterm {__XTERM_VERSION__}</span>
        {versions && (
          <>
            <span>node-pty {versions.nodePty}</span>
            <span>
              conpty: {status?.useConptyDll === undefined ? '…' : status.useConptyDll ? 'bundled dll' : 'Windows inbox'}
            </span>
            <span>Win build {versions.windowsBuild}</span>
            <span>Electron {versions.electron}</span>
          </>
        )}
        {status?.exited !== undefined && <span className="exited">exited ({status.exited})</span>}
        <span className="spacer" />
        <label>
          renderer
          <select
            value={settings.renderer}
            onChange={(e) => updateSettings({ renderer: e.target.value as RendererKind })}
          >
            <option value="auto">auto</option>
            <option value="webgl">webgl</option>
            <option value="dom">dom</option>
          </select>
        </label>
        <label>
          lineHeight
          <input
            type="number"
            step={0.05}
            min={0.8}
            max={2}
            value={settings.lineHeight}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) {
                updateSettings({ lineHeight: v });
              }
            }}
          />
        </label>
        <label title="Use node-pty's bundled conpty.dll (VS Code default) instead of Windows' inbox ConPTY">
          <input
            type="checkbox"
            checked={settings.useConptyDll}
            onChange={(e) => updateSettings({ useConptyDll: e.target.checked })}
          />
          conpty.dll
        </label>
      </footer>
    </div>
  );
}
