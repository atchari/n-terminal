import { create } from 'zustand';
import { DEFAULT_CONFIG } from '../../shared/types';
import type { AppConfig, AppSettings } from '../../shared/types';

interface ConfigState {
  loaded: boolean;
  config: AppConfig;
  load(): Promise<void>;
  updateSettings(patch: Partial<AppSettings>): void;
}

export const useConfigStore = create<ConfigState>((set, get) => ({
  loaded: false,
  config: DEFAULT_CONFIG,
  async load() {
    const config = await window.thaiterm.config.load();
    set({ config, loaded: true });
  },
  updateSettings(patch) {
    const prev = get().config;
    const config: AppConfig = { ...prev, settings: { ...prev.settings, ...patch } };
    set({ config });
    void window.thaiterm.config.save(config);
  },
}));
