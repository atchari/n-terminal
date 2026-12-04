import { useState } from 'react';
import type { DragEvent } from 'react';
import type { Project } from '../../shared/types';
import { colorStyle } from '../lib/color-style';
import { useFadingScrollbar } from '../lib/use-fading-scrollbar';
import { describeSync, useGitSyncPolling, useProjectSync } from '../store/git-sync-store';
import { effectiveColor, projectColor, samePath, tabsOf } from '../store/workspace-store';
import type { Tab } from '../store/workspace-store';
import { EditableTitle } from './EditableTitle';
import { FileTree } from './FileTree';
import { GitPanel } from './GitPanel';

interface Props {
  projects: Project[];
  peacock: Record<string, string>;
  tabs: Tab[];
  activeTabId: string | undefined;
  activeProjectId: string | null;
  onAddProject(): void;
  onSelectProject(id: string | null): void;
  onToggleCollapsed(id: string): void;
  onRenameProject(id: string, name: string): void;
  onRemoveProject(id: string): void;
  onMoveProject(id: string, toIndex: number): void;
  onNewTerminal(projectId: string | null): void;
  onOpenClaude(projectId: string | null): void;
  onActivateTab(id: string): void;
  onCloseTab(id: string): void;
  onRenameTab(id: string, title: string): void;
  /** Right-click: open the color picker for a project or a terminal. */
  onColorMenu(kind: 'project' | 'tab', id: string, x: number, y: number): void;
  /** Show/hide the project's working tree. */
  onToggleFiles(projectId: string): void;
  onToggleGit(projectId: string): void;
  onOpenDiff(projectId: string, repoRoot: string, relPath: string, staged: boolean): void;
  onOpenFile(projectId: string, path: string): void;
  /** Path of the file in the active tab (highlighted in the tree). */
  activeFilePath: string | undefined;
}

function GitIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.3">
        <circle cx="4.5" cy="3.5" r="1.6" />
        <circle cx="4.5" cy="12.5" r="1.6" />
        <circle cx="11.5" cy="5" r="1.6" />
        <path d="M4.5 5.1v5.8M11.5 6.6c0 3-7 2-7 4.3" />
      </g>
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M1.5 3.5h4.2l1.4 1.5h7.4v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** ↑ to push / ↓ to pull / ⇡ not published, next to the project name. */
function SyncBadge({ dir }: { dir: string }) {
  const sync = useProjectSync(dir);
  if (!sync) {
    return null;
  }
  const text = describeSync(sync);
  if (!text) {
    return null;
  }
  return (
    <span className="project-sync" title={text}>
      {!sync.upstream ? '⇡' : `${sync.behind > 0 ? `↓${sync.behind}` : ''}${sync.ahead > 0 ? `↑${sync.ahead}` : ''}`}
    </span>
  );
}

const DRAG_TYPE = 'application/x-nterm-project';

/** Where the terminal is relative to its project root ("" = at the root). */
function relativeLocation(cwd: string, root: string | undefined): string {
  if (!cwd) {
    return '';
  }
  if (!root) {
    return cwd;
  }
  if (samePath(cwd, root)) {
    return '';
  }
  const r = root.replace(/[\\/]+$/, '');
  if (cwd.toLowerCase().startsWith(`${r.toLowerCase()}\\`) || cwd.toLowerCase().startsWith(`${r.toLowerCase()}/`)) {
    return cwd.slice(r.length + 1);
  }
  return cwd;
}

export function Sidebar(props: Props) {
  const { projects, peacock, tabs, activeTabId, activeProjectId } = props;
  const [editingTabId, setEditingTabId] = useState<string | undefined>();
  const [editingProjectId, setEditingProjectId] = useState<string | undefined>();
  const onScroll = useFadingScrollbar();
  useGitSyncPolling(projects.map((p) => p.path));
  const [dropTarget, setDropTarget] = useState<string | undefined>();
  // Files live in the tree and the tab bar; the sidebar lists terminals only.
  const terminalsOf = (projectId: string | null): Tab[] => tabsOf(tabs, projectId).filter((t) => t.kind !== 'file');
  const ungrouped = terminalsOf(null);

  const renderTab = (tab: Tab, root: string | undefined) => {
    const rel = relativeLocation(tab.cwd, root);
    // Don't repeat the folder when the title already is that folder's name.
    const where = rel && rel.toLowerCase() !== tab.title.toLowerCase() ? rel : '';
    const color = effectiveColor(tab, projects, peacock);
    return (
      <div
        key={tab.id}
        className={`side-tab${tab.id === activeTabId ? ' active' : ''}${color ? ' colored' : ''}`}
        style={colorStyle(color)}
        onContextMenu={(e) => {
          e.preventDefault();
          props.onColorMenu('tab', tab.id, e.clientX, e.clientY);
        }}
        title={tab.cwd || '~'}
        onClick={() => props.onActivateTab(tab.id)}
        onDoubleClick={() => setEditingTabId(tab.id)}
      >
        <span className="side-tab-icon">{tab.startupCommand === 'claude' ? '✳' : '›'}</span>
        <EditableTitle
          className="side-tab-title"
          value={tab.title}
          editing={tab.id === editingTabId}
          onCommit={(v) => {
            setEditingTabId(undefined);
            props.onRenameTab(tab.id, v);
          }}
          onCancel={() => setEditingTabId(undefined)}
        />
        {where && <span className="side-tab-where">{where}</span>}
        {!tab.started && <span className="side-tab-idle" title="Not started yet — click to start" />}
        <button
          className="icon-btn side-tab-close"
          title="Close terminal"
          onClick={(e) => {
            e.stopPropagation();
            props.onCloseTab(tab.id);
          }}
        >
          ×
        </button>
      </div>
    );
  };

  const onDrop = (e: DragEvent, index: number): void => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setDropTarget(undefined);
    if (id) {
      e.preventDefault();
      props.onMoveProject(id, index);
    }
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span>PROJECTS</span>
        <button className="icon-btn" title="Add project folder" onClick={props.onAddProject}>
          ＋
        </button>
      </div>
      <div className="sidebar-scroll fading-scrollbar" onScroll={onScroll}>
        {projects.length === 0 && (
          <button className="sidebar-empty" onClick={props.onAddProject}>
            Add a project folder…
          </button>
        )}
        {projects.map((project, index) => {
          const projectTabs = terminalsOf(project.id);
          const selected = activeProjectId === project.id;
          const pColor = projectColor(project, peacock);
          const fromPeacock = !project.color && peacock[project.id] !== undefined;
          return (
            <section key={project.id} className="project">
              <div
                className={`project-header${selected ? ' selected' : ''}${dropTarget === project.id ? ' drop-target' : ''}${pColor ? ' colored' : ''}`}
                style={colorStyle(pColor)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onColorMenu('project', project.id, e.clientX, e.clientY);
                }}
                title={`${project.path}\nDouble-click to rename · right-click for color`}
                draggable={editingProjectId !== project.id}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_TYPE, project.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(DRAG_TYPE)) {
                    e.preventDefault();
                    setDropTarget(project.id);
                  }
                }}
                onDragLeave={() => setDropTarget((t) => (t === project.id ? undefined : t))}
                onDrop={(e) => onDrop(e, index)}
                onClick={() => props.onSelectProject(project.id)}
                onDoubleClick={() => setEditingProjectId(project.id)}
              >
                <button
                  className="icon-btn chevron"
                  title={project.collapsed ? 'Expand' : 'Collapse'}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onToggleCollapsed(project.id);
                  }}
                >
                  {project.collapsed ? '▸' : '▾'}
                </button>
                <span
                  className={`project-dot${fromPeacock ? ' peacock' : ''}`}
                  title={fromPeacock ? 'Color from Peacock (.vscode/settings.json)' : undefined}
                />
                <EditableTitle
                  className="project-name"
                  value={project.name}
                  editing={editingProjectId === project.id}
                  onCommit={(v) => {
                    setEditingProjectId(undefined);
                    props.onRenameProject(project.id, v);
                  }}
                  onCancel={() => setEditingProjectId(undefined)}
                />
                <SyncBadge dir={project.path} />
                {project.collapsed && projectTabs.length > 0 && (
                  <span className="project-count">{projectTabs.length}</span>
                )}
                <button
                  className={`icon-btn files-toggle${project.filesOpen ? ' on' : ''}`}
                  title={project.filesOpen ? 'Hide files' : 'Show files (working tree)'}
                  aria-pressed={project.filesOpen === true}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onToggleFiles(project.id);
                  }}
                >
                  <FolderIcon />
                </button>
                <button
                  className={`icon-btn files-toggle${project.gitOpen ? ' on' : ''}`}
                  title={project.gitOpen ? 'Hide source control' : 'Source control (git)'}
                  aria-pressed={project.gitOpen === true}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onToggleGit(project.id);
                  }}
                >
                  <GitIcon />
                </button>
                <span className="project-actions">
                  <button
                    className="icon-btn"
                    title="New terminal in this project"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onNewTerminal(project.id);
                    }}
                  >
                    ＋
                  </button>
                  <button
                    className="icon-btn"
                    title="Open Claude here"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onOpenClaude(project.id);
                    }}
                  >
                    ✳
                  </button>
                  <button
                    className="icon-btn"
                    title="Remove project from sidebar (the folder is not deleted)"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onRemoveProject(project.id);
                    }}
                  >
                    ×
                  </button>
                </span>
              </div>
              {!project.collapsed && projectTabs.map((t) => renderTab(t, project.path))}
              {!project.collapsed && project.gitOpen && (
                <GitPanel
                  projectDir={project.path}
                  onOpenDiff={(root, rel, staged) => props.onOpenDiff(project.id, root, rel, staged)}
                  onOpenFile={(p) => props.onOpenFile(project.id, p)}
                />
              )}
              {!project.collapsed && project.filesOpen && (
                <FileTree
                  root={project.path}
                  activeFilePath={props.activeFilePath}
                  onOpenFile={(path) => props.onOpenFile(project.id, path)}
                />
              )}
            </section>
          );
        })}
        {ungrouped.length > 0 && (
          <section className="project">
            <div
              className={`project-header ungrouped${activeProjectId === null ? ' selected' : ''}`}
              onClick={() => props.onSelectProject(null)}
            >
              <span className="project-name">Other terminals</span>
              <span className="project-actions">
                <button
                  className="icon-btn"
                  title="New terminal"
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onNewTerminal(null);
                  }}
                >
                  ＋
                </button>
              </span>
            </div>
            {ungrouped.map((t) => renderTab(t, undefined))}
          </section>
        )}
      </div>
    </aside>
  );
}
