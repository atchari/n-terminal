import { useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Tab } from '../store/tabs-store';

interface Props {
  tabs: Tab[];
  activeId: string | undefined;
  onActivate(id: string): void;
  onClose(id: string): void;
  onRename(id: string, title: string): void;
  onNew(): void;
}

export function TabBar({ tabs, activeId, onActivate, onClose, onRename, onNew }: Props) {
  const [editingId, setEditingId] = useState<string | undefined>();

  const commit = (id: string, value: string): void => {
    setEditingId(undefined);
    onRename(id, value);
  };

  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        const editing = tab.id === editingId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            className={`tab${active ? ' active' : ''}`}
            title={tab.cwd ? `${tab.title}\n${tab.cwd}` : tab.title}
            onMouseDown={(e: MouseEvent) => {
              // Middle click closes, like browsers / VS Code.
              if (e.button === 1) {
                e.preventDefault();
                onClose(tab.id);
              }
            }}
            onClick={() => onActivate(tab.id)}
            onDoubleClick={() => setEditingId(tab.id)}
          >
            {editing ? (
              <input
                className="tab-rename"
                autoFocus
                defaultValue={tab.title}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onBlur={(e) => commit(tab.id, e.currentTarget.value)}
                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    commit(tab.id, e.currentTarget.value);
                    onActivate(tab.id);
                  } else if (e.key === 'Escape') {
                    setEditingId(undefined);
                    onActivate(tab.id);
                  }
                }}
              />
            ) : (
              <span className="tab-title">{tab.title}</span>
            )}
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
      <button className="tab-new" title="New tab (Ctrl+T)" aria-label="New tab" onClick={onNew}>
        +
      </button>
    </div>
  );
}
