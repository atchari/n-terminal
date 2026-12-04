import { app } from 'electron';
import { promises as fs, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { CONFIG_VERSION, DEFAULT_CONFIG, DEFAULT_SETTINGS, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '../shared/types';
import type { AppConfig, AppSettings, Project, ProjectGroup, RendererKind, ShellKind, TabState } from '../shared/types';

const SHELLS: readonly ShellKind[] = ['pwsh', 'powershell', 'cmd', 'wsl'];
const RENDERERS: readonly RendererKind[] = ['auto', 'webgl', 'dom'];
const SAVE_DEBOUNCE_MS = 300;

function configPath(): string {
  return join(app.getPath('userData'), 'config.json');
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pick<T>(value: unknown, guard: (v: unknown) => v is T, fallback: T): T {
  return guard(value) ? value : fallback;
}

const isString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isShell = (v: unknown): v is ShellKind => SHELLS.includes(v as ShellKind);
const isRenderer = (v: unknown): v is RendererKind => RENDERERS.includes(v as RendererKind);
const isAbsPath = (v: unknown): v is string => isString(v) && v.length < 4096 && isAbsolute(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const isOrder = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

export function sanitizeSettings(raw: unknown): AppSettings {
  const s = isRecord(raw) ? raw : {};
  const d = DEFAULT_SETTINGS;
  return {
    defaultShell: pick(s['defaultShell'], isShell, d.defaultShell),
    fontFamily: pick(s['fontFamily'], isString, d.fontFamily),
    fontSize: pick(s['fontSize'], isPositive, d.fontSize),
    lineHeight: pick(s['lineHeight'], isPositive, d.lineHeight),
    renderer: pick(s['renderer'], isRenderer, d.renderer),
    useConptyDll: pick(s['useConptyDll'], isBool, d.useConptyDll),
    sidebarWidth: isPositive(s['sidebarWidth'])
      ? Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, s['sidebarWidth'])))
      : d.sidebarWidth,
  };
}

function sanitizeGroup(raw: unknown, index: number): ProjectGroup | undefined {
  if (!isRecord(raw) || !isId(raw['id'])) {
    return undefined;
  }
  const g: ProjectGroup = {
    id: raw['id'],
    name: isString(raw['name']) ? raw['name'].slice(0, 200) : 'Group',
    collapsed: raw['collapsed'] === true,
    order: isOrder(raw['order']) ? raw['order'] : index,
  };
  if (isColor(raw['color'])) {
    g.color = raw['color'];
  }
  return g;
}

function sanitizeProject(raw: unknown, index: number, groupIds: Set<string>): Project | undefined {
  if (!isRecord(raw) || !isId(raw['id']) || !isAbsPath(raw['path'])) {
    return undefined;
  }
  const p: Project = {
    id: raw['id'],
    name: isString(raw['name']) ? raw['name'].slice(0, 200) : raw['path'],
    path: raw['path'],
    collapsed: isBool(raw['collapsed']) ? raw['collapsed'] : false,
    order: isOrder(raw['order']) ? raw['order'] : index,
  };
  if (isColor(raw['color'])) {
    p.color = raw['color'];
  }
  if (raw['filesOpen'] === true) {
    p.filesOpen = true;
  }
  if (raw['gitOpen'] === true) {
    p.gitOpen = true;
  }
  const groupId = raw['groupId'];
  if (isId(groupId) && groupIds.has(groupId)) {
    p.groupId = groupId;
  }
  return p;
}

function sanitizeTab(raw: unknown, index: number, projectIds: Set<string>): TabState | undefined {
  if (!isRecord(raw) || !isId(raw['id']) || !isAbsPath(raw['cwd'])) {
    return undefined;
  }
  const projectId = raw['projectId'];
  const t: TabState = {
    id: raw['id'],
    projectId: isId(projectId) && projectIds.has(projectId) ? projectId : null,
    title: isString(raw['title']) ? raw['title'].slice(0, 200) : 'Terminal',
    renamed: raw['renamed'] === true,
    cwd: raw['cwd'],
    shell: pick(raw['shell'], isShell, DEFAULT_SETTINGS.defaultShell),
    pinned: raw['pinned'] === true,
    order: isOrder(raw['order']) ? raw['order'] : index,
  };
  if (isColor(raw['color'])) {
    t.color = raw['color'];
  }
  if (isString(raw['startupCommand'])) {
    t.startupCommand = raw['startupCommand'].slice(0, 1000);
  }
  if (raw['kind'] === 'file') {
    if (!isAbsPath(raw['filePath'])) {
      return undefined;
    }
    t.kind = 'file';
    t.filePath = raw['filePath'];
    delete t.startupCommand;
  }
  // Only project terminals and pinned tabs are persisted.
  return t.projectId !== null || t.pinned ? t : undefined;
}

/** Validates/migrates whatever is on disk (or comes over IPC) into the current schema. */
export function sanitizeConfig(raw: unknown): AppConfig {
  if (!isRecord(raw)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  // Migrations, keyed on raw.version:
  //   v1 -> v2: project groups were added. A v1 file has no `groups` and no `Project.groupId`,
  //             which sanitizes to "no groups, every project ungrouped" — nothing else to convert.
  const groups = (Array.isArray(raw['groups']) ? raw['groups'] : [])
    .map(sanitizeGroup)
    .filter((g): g is ProjectGroup => g !== undefined);
  const groupIds = new Set(groups.map((g) => g.id));
  const projects = (Array.isArray(raw['projects']) ? raw['projects'] : [])
    .map((p, i) => sanitizeProject(p, i, groupIds))
    .filter((p): p is Project => p !== undefined);
  const projectIds = new Set(projects.map((p) => p.id));
  const tabs = (Array.isArray(raw['tabs']) ? raw['tabs'] : [])
    .map((t, i) => sanitizeTab(t, i, projectIds))
    .filter((t): t is TabState => t !== undefined);
  const config: AppConfig = {
    version: CONFIG_VERSION,
    groups,
    projects,
    tabs,
    settings: sanitizeSettings(raw['settings']),
  };
  if (isId(raw['activeTabId']) && tabs.some((t) => t.id === raw['activeTabId'])) {
    config.activeTabId = raw['activeTabId'];
  }
  return config;
}

let cache: AppConfig | undefined;
let dirty = false;
let timer: NodeJS.Timeout | undefined;
let writeChain: Promise<void> = Promise.resolve();

export async function loadConfig(): Promise<AppConfig> {
  if (cache) {
    return cache;
  }
  try {
    const text = await fs.readFile(configPath(), 'utf8');
    cache = sanitizeConfig(JSON.parse(text));
  } catch {
    cache = structuredClone(DEFAULT_CONFIG);
  }
  return cache;
}

function tmpPath(kind: 'async' | 'sync'): string {
  return `${configPath()}.${process.pid}.${kind}.tmp`;
}

/** Saves are debounced; the file is written atomically (temp file, then rename). */
export function saveConfig(config: unknown): void {
  cache = sanitizeConfig(config);
  dirty = true;
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    timer = undefined;
    if (!dirty || !cache) {
      return;
    }
    dirty = false;
    const text = JSON.stringify(cache, null, 2);
    writeChain = writeChain
      .then(async () => {
        await fs.mkdir(app.getPath('userData'), { recursive: true });
        await fs.writeFile(tmpPath('async'), text, 'utf8');
        await fs.rename(tmpPath('async'), configPath());
      })
      .catch((e: unknown) => console.error('Failed to save config', e));
  }, SAVE_DEBOUNCE_MS);
}

/** Write any pending change synchronously; called right before the app quits. */
export function flushConfigSync(): void {
  if (timer) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (!dirty || !cache) {
    return;
  }
  dirty = false;
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(tmpPath('sync'), JSON.stringify(cache, null, 2), 'utf8');
    renameSync(tmpPath('sync'), configPath());
  } catch (e) {
    console.error('Failed to flush config', e);
  }
}

/** Root folders of the projects currently in the sidebar (file access is limited to these). */
export function getProjectRoots(): string[] {
  return cache ? cache.projects.map((p) => p.path) : [];
}
