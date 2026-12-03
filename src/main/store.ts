import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_CONFIG, DEFAULT_SETTINGS } from '../shared/types';
import type { AppConfig, AppSettings, RendererKind, ShellKind } from '../shared/types';

const SHELLS: readonly ShellKind[] = ['pwsh', 'powershell', 'cmd', 'wsl'];
const RENDERERS: readonly RendererKind[] = ['auto', 'webgl', 'dom'];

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
  };
}

/** Validates/migrates whatever is on disk into the current schema. */
export function sanitizeConfig(raw: unknown): AppConfig {
  if (!isRecord(raw)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  // Only version 1 exists so far; future migrations go here, keyed on raw.version.
  return {
    version: 1,
    // Projects/tabs are validated in detail once Phase 2/3 use them.
    projects: Array.isArray(raw['projects']) ? (raw['projects'] as AppConfig['projects']) : [],
    tabs: Array.isArray(raw['tabs']) ? (raw['tabs'] as AppConfig['tabs']) : [],
    settings: sanitizeSettings(raw['settings']),
  };
}

let cache: AppConfig | undefined;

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

let writeChain: Promise<void> = Promise.resolve();

/** Atomic write: temp file, then rename. Writes are serialized. */
export function saveConfig(config: unknown): Promise<void> {
  const clean = sanitizeConfig(config);
  cache = clean;
  writeChain = writeChain.then(async () => {
    const target = configPath();
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(clean, null, 2), 'utf8');
    await fs.rename(tmp, target);
  }).catch((e: unknown) => {
    console.error('Failed to save config', e);
  });
  return writeChain;
}
