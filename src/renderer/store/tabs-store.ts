import { create } from 'zustand';
import type { ShellKind, TabState } from '../../shared/types';

/** Runtime tab state. `title` is what the tab shows; `renamed` means the user set it. */
export interface Tab extends TabState {
  renamed: boolean;
  /** Title from the cwd folder name or OSC 0/2; shown whenever the user hasn't renamed the tab. */
  autoTitle: string;
}

interface NewTabOptions {
  cwd?: string;
  shell?: ShellKind;
}

interface TabsState {
  tabs: Tab[];
  activeId: string | undefined;
  newTab(opts?: NewTabOptions): string;
  closeTab(id: string): void;
  activate(id: string): void;
  /** +1 = next, -1 = previous (wraps around). */
  cycle(delta: 1 | -1): void;
  rename(id: string, title: string): void;
  setAutoTitle(id: string, title: string): void;
  setCwd(id: string, cwd: string): void;
}

export function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

function patch(tabs: Tab[], id: string, fn: (t: Tab) => Tab): Tab[] {
  return tabs.map((t) => (t.id === id ? fn(t) : t));
}

export const useTabsStore = create<TabsState>((set, get) => ({
  tabs: [],
  activeId: undefined,

  newTab(opts) {
    const { tabs, activeId } = get();
    const active = tabs.find((t) => t.id === activeId);
    // New tabs open where the current tab started (projects come in Phase 2).
    const cwd = opts?.cwd ?? active?.cwd ?? '';
    const shell = opts?.shell ?? active?.shell ?? 'pwsh';
    const autoTitle = cwd ? folderName(cwd) : 'Terminal';
    const tab: Tab = {
      id: crypto.randomUUID(),
      projectId: null,
      title: autoTitle,
      autoTitle,
      renamed: false,
      cwd,
      shell,
      pinned: false,
      order: tabs.length,
    };
    set({ tabs: [...tabs, tab], activeId: tab.id });
    return tab.id;
  },

  closeTab(id) {
    const { tabs, activeId } = get();
    const index = tabs.findIndex((t) => t.id === id);
    if (index === -1) {
      return;
    }
    const rest = tabs.filter((t) => t.id !== id).map((t, i) => ({ ...t, order: i }));
    let nextActive = activeId;
    if (activeId === id) {
      // Prefer the tab to the right, like most tab UIs.
      nextActive = rest[Math.min(index, rest.length - 1)]?.id;
    }
    set({ tabs: rest, activeId: nextActive });
  },

  activate(id) {
    if (get().tabs.some((t) => t.id === id)) {
      set({ activeId: id });
    }
  },

  cycle(delta) {
    const { tabs, activeId } = get();
    if (tabs.length < 2) {
      return;
    }
    const i = tabs.findIndex((t) => t.id === activeId);
    const next = tabs[(i + delta + tabs.length) % tabs.length];
    set({ activeId: next.id });
  },

  rename(id, title) {
    const trimmed = title.trim();
    set({
      tabs: patch(get().tabs, id, (t) =>
        // An empty name reverts to the automatic title.
        trimmed ? { ...t, title: trimmed, renamed: true } : { ...t, title: t.autoTitle, renamed: false },
      ),
    });
  },

  setAutoTitle(id, title) {
    set({
      tabs: patch(get().tabs, id, (t) => ({ ...t, autoTitle: title, title: t.renamed ? t.title : title })),
    });
  },

  setCwd(id, cwd) {
    set({ tabs: patch(get().tabs, id, (t) => ({ ...t, cwd })) });
  },
}));
