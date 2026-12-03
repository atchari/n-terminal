import { useCallback, useEffect, useState } from 'react';
import type { RendererKind, VersionInfo } from '../shared/types';
import { TabBar } from './components/TabBar';
import { TerminalView } from './components/TerminalView';
import type { TerminalStatus } from './components/TerminalView';
import { useConfigStore } from './store/config-store';
import { folderName, useTabsStore } from './store/tabs-store';

/** Shells set the console title to their own executable path; that's noise, keep the folder name. */
function isUsefulTitle(title: string): boolean {
  const t = title.trim();
  return t.length > 0 && !/\.exe$/i.test(t);
}

export function App() {
  const loaded = useConfigStore((s) => s.loaded);
  const settings = useConfigStore((s) => s.config.settings);
  const load = useConfigStore((s) => s.load);
  const updateSettings = useConfigStore((s) => s.updateSettings);

  const tabs = useTabsStore((s) => s.tabs);
  const activeId = useTabsStore((s) => s.activeId);
  const newTab = useTabsStore((s) => s.newTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const activate = useTabsStore((s) => s.activate);
  const rename = useTabsStore((s) => s.rename);
  const setAutoTitle = useTabsStore((s) => s.setAutoTitle);
  const setCwd = useTabsStore((s) => s.setCwd);

  const [versions, setVersions] = useState<VersionInfo | undefined>();
  const [statuses, setStatuses] = useState<Record<string, TerminalStatus>>({});
  const [focusToken, setFocusToken] = useState(0);
  const refocus = useCallback(() => setFocusToken((n) => n + 1), []);

  useEffect(() => {
    void load().then(() => {
      if (useTabsStore.getState().tabs.length === 0) {
        useTabsStore.getState().newTab({ shell: useConfigStore.getState().config.settings.defaultShell });
      }
    });
    void window.nterm.app.versions().then(setVersions);
  }, [load]);

  const doClose = useCallback(
    (id: string) => {
      closeTab(id);
      setStatuses((s) => {
        const next = { ...s };
        delete next[id];
        return next;
      });
      refocus();
    },
    [closeTab, refocus],
  );

  // App shortcuts run in the capture phase so xterm never sees them.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }
      const key = e.key.toLowerCase();
      const st = useTabsStore.getState();
      let handled = true;
      if (key === 't' && !e.shiftKey) {
        st.newTab();
        refocus();
      } else if (key === 'w' && !e.shiftKey) {
        if (st.activeId) {
          doClose(st.activeId);
        }
      } else if (e.key === 'Tab') {
        st.cycle(e.shiftKey ? -1 : 1);
        refocus();
      } else {
        handled = false;
      }
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [doClose, refocus]);

  if (!loaded) {
    return null;
  }

  const status = activeId ? statuses[activeId] : undefined;

  return (
    <div className="app">
      <TabBar
        tabs={tabs}
        activeId={activeId}
        onActivate={(id) => {
          activate(id);
          refocus();
        }}
        onClose={doClose}
        onRename={rename}
        onNew={() => {
          newTab();
          refocus();
        }}
      />
      <main className="terminal-area">
        {tabs.map((tab) => (
          <TerminalView
            key={tab.id}
            settings={settings}
            // The cwd prop only seeds the spawn; later setCwd() must not respawn the shell.
            cwd={tab.cwd === '' ? undefined : tab.cwd}
            shell={tab.shell}
            visible={tab.id === activeId}
            focusToken={focusToken}
            onStatus={(s) => setStatuses((prev) => ({ ...prev, [tab.id]: s }))}
            onReady={(cwd) => {
              if (!tab.cwd) {
                setCwd(tab.id, cwd);
                setAutoTitle(tab.id, folderName(cwd));
              }
            }}
            onTitle={(title) => {
              if (isUsefulTitle(title)) {
                setAutoTitle(tab.id, title);
              }
            }}
            onExit={(code) => {
              // Like Windows Terminal's "graceful" close: clean exits close the tab; errors stay visible.
              if (code === 0) {
                doClose(tab.id);
              }
            }}
          />
        ))}
        {tabs.length === 0 && (
          <div className="empty-state">
            <button
              onClick={() => {
                newTab({ shell: settings.defaultShell });
                refocus();
              }}
            >
              New terminal <kbd>Ctrl+T</kbd>
            </button>
          </div>
        )}
      </main>
      <footer className="status-bar">
        <span title="Renderer actually in use">
          renderer: <b>{status?.renderer ?? '…'}</b>
        </span>
        <span>{status ? `${status.cols}×${status.rows}` : ''}</span>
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
          <select value={settings.renderer} onChange={(e) => updateSettings({ renderer: e.target.value as RendererKind })}>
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
        <label title="Use node-pty's bundled conpty.dll (VS Code default) for new tabs, instead of Windows' inbox ConPTY">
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
