import { useCallback, useEffect, useState } from 'react';
import type { DirEntry } from '../../shared/types';
import { watchDir } from '../lib/fs-watch';

interface Props {
  root: string;
  activeFilePath: string | undefined;
  onOpenFile(path: string): void;
}

interface DirProps {
  dir: string;
  depth: number;
  expanded: Set<string>;
  toggle(path: string): void;
  activeKey: string | undefined;
  onOpenFile(path: string): void;
}

/** One folder's entries. Loaded when shown and re-listed whenever the folder changes on disk. */
function DirChildren({ dir, depth, expanded, toggle, activeKey, onOpenFile }: DirProps) {
  const [entries, setEntries] = useState<DirEntry[] | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let alive = true;
    const load = (): void => {
      window.nterm.fs
        .listDir(dir)
        .then((e) => {
          if (alive) {
            setEntries(e);
            setError(undefined);
          }
        })
        .catch((e: unknown) => {
          if (alive) {
            setError(String(e));
          }
        });
    };
    load();
    const unwatch = watchDir(dir, () => load());
    return () => {
      alive = false;
      unwatch();
    };
  }, [dir]);

  const indent = { paddingLeft: 22 + depth * 12 };
  if (error) {
    return (
      <div className="tree-row tree-note" style={indent}>
        Cannot read folder
      </div>
    );
  }
  if (!entries) {
    return (
      <div className="tree-row tree-note" style={indent}>
        Loading…
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <div className="tree-row tree-note" style={indent}>
        Empty
      </div>
    );
  }
  return (
    <>
      {entries.map((e) => {
        const open = e.kind === 'dir' && expanded.has(e.path.toLowerCase());
        const active = e.kind === 'file' && e.path.toLowerCase() === activeKey;
        return (
          <div key={e.path}>
            <div
              className={`tree-row ${e.kind}${active ? ' active' : ''}${e.name.startsWith('.') ? ' dotfile' : ''}`}
              style={indent}
              title={e.path}
              onClick={() => (e.kind === 'dir' ? toggle(e.path) : onOpenFile(e.path))}
            >
              <span className="tree-twisty">{e.kind === 'dir' ? (open ? '▾' : '▸') : ''}</span>
              <span className="tree-name">{e.name}</span>
            </div>
            {open && (
              <DirChildren
                dir={e.path}
                depth={depth + 1}
                expanded={expanded}
                toggle={toggle}
                activeKey={activeKey}
                onOpenFile={onOpenFile}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

/** Working tree of a project folder, shown in the sidebar under the project's terminals. */
export function FileTree({ root, activeFilePath, onOpenFile }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const k = path.toLowerCase();
      if (next.has(k)) {
        next.delete(k);
      } else {
        next.add(k);
      }
      return next;
    });
  }, []);

  return (
    <div className="file-tree">
      <DirChildren
        dir={root}
        depth={0}
        expanded={expanded}
        toggle={toggle}
        activeKey={activeFilePath?.toLowerCase()}
        onOpenFile={onOpenFile}
      />
    </div>
  );
}
