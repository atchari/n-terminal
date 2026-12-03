import { useState } from 'react';
import type { DragEvent } from 'react';
import type { Project } from '../../shared/types';
import { colorStyle } from '../lib/color-style';
import { effectiveColor, samePath, tabsOf } from '../store/workspace-store';
import type { Tab } from '../store/workspace-store';
import { EditableTitle } from './EditableTitle';

interface Props {
  projects: Project[];
  tabs: Tab[];
  activeTabId: string | undefined;
  activeProjectId: string | null;
  onAddProject(): void;
  onSelectProject(id: string | null): void;
  onToggleCollapsed(id: string): void;
  onRemoveProject(id: string): void;
  onMoveProject(id: string, toIndex: number): void;
  onNewTerminal(projectId: string | null): void;
  onOpenClaude(projectId: string | null): void;
  onActivateTab(id: string): void;
  onCloseTab(id: string): void;
  onRenameTab(id: string, title: string): void;
  /** Right-click: open the color picker for a project or a terminal. */
  onColorMenu(kind: 'project' | 'tab', id: string, x: number, y: number): void;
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
  const { projects, tabs, activeTabId, activeProjectId } = props;
  const [editingTabId, setEditingTabId] = useState<string | undefined>();
  const [dropTarget, setDropTarget] = useState<string | undefined>();
  const ungrouped = tabsOf(tabs, null);

  const renderTab = (tab: Tab, root: string | undefined) => {
    const rel = relativeLocation(tab.cwd, root);
    // Don't repeat the folder when the title already is that folder's name.
    const where = rel && rel.toLowerCase() !== tab.title.toLowerCase() ? rel : '';
    const color = effectiveColor(tab, projects);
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
      <div className="sidebar-scroll">
        {projects.length === 0 && (
          <button className="sidebar-empty" onClick={props.onAddProject}>
            Add a project folder…
          </button>
        )}
        {projects.map((project, index) => {
          const projectTabs = tabsOf(tabs, project.id);
          const selected = activeProjectId === project.id;
          return (
            <section key={project.id} className="project">
              <div
                className={`project-header${selected ? ' selected' : ''}${dropTarget === project.id ? ' drop-target' : ''}${project.color ? ' colored' : ''}`}
                style={colorStyle(project.color)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onColorMenu('project', project.id, e.clientX, e.clientY);
                }}
                title={project.path}
                draggable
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
                <span className="project-dot" />
                <span className="project-name">{project.name}</span>
                {project.collapsed && projectTabs.length > 0 && (
                  <span className="project-count">{projectTabs.length}</span>
                )}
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
