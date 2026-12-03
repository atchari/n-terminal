import { useState } from 'react';
import type { Tab } from '../store/workspace-store';
import { EditableTitle } from './EditableTitle';

interface Props {
  /** Tabs of the active project (or of Ungrouped). */
  tabs: Tab[];
  activeId: string | undefined;
  onActivate(id: string): void;
  onClose(id: string): void;
  onRename(id: string, title: string): void;
  onNew(): void;
  onOpenClaude(): void;
}

export function TabBar({ tabs, activeId, onActivate, onClose, onRename, onNew, onOpenClaude }: Props) {
  const [editingId, setEditingId] = useState<string | undefined>();

  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            className={`tab${active ? ' active' : ''}`}
            title={`${tab.title}\n${tab.cwd || '~'}`}
            onMouseDown={(e) => {
              // Middle click closes, like browsers / VS Code.
              if (e.button === 1) {
                e.preventDefault();
                onClose(tab.id);
              }
            }}
            onClick={() => onActivate(tab.id)}
            onDoubleClick={() => setEditingId(tab.id)}
          >
            <EditableTitle
              className="tab-title"
              value={tab.title}
              editing={tab.id === editingId}
              onCommit={(v) => {
                setEditingId(undefined);
                onRename(tab.id, v);
                onActivate(tab.id);
              }}
              onCancel={() => {
                setEditingId(undefined);
                onActivate(tab.id);
              }}
            />
            <button
              className="tab-close"
              title="Close (Ctrl+W)"
              aria-label={`Close ${tab.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab.id);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
      <button className="tab-new" title="New terminal (Ctrl+T)" aria-label="New terminal" onClick={onNew}>
        +
      </button>
      <button className="tab-claude" title="Open Claude here (Ctrl+Shift+L)" onClick={onOpenClaude}>
        ✳ Claude
      </button>
    </div>
  );
}
