import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { NTermApi } from '../shared/api';
import { IpcChannel } from '../shared/types';

const api: NTermApi = {
  pty: {
    create: (opts) => ipcRenderer.invoke(IpcChannel.PtyCreate, opts),
    write: (id, data) => ipcRenderer.send(IpcChannel.PtyWrite, id, data),
    resize: (id, cols, rows) => ipcRenderer.send(IpcChannel.PtyResize, id, cols, rows),
    ack: (id, count) => ipcRenderer.send(IpcChannel.PtyAck, id, count),
    kill: (id) => ipcRenderer.invoke(IpcChannel.PtyKill, id),
    onData: (cb) => {
      const listener = (_e: IpcRendererEvent, id: string, data: string): void => cb(id, data);
      ipcRenderer.on(IpcChannel.PtyData, listener);
      return () => ipcRenderer.removeListener(IpcChannel.PtyData, listener);
    },
    onExit: (cb) => {
      const listener = (_e: IpcRendererEvent, id: string, code: number): void => cb(id, code);
      ipcRenderer.on(IpcChannel.PtyExit, listener);
      return () => ipcRenderer.removeListener(IpcChannel.PtyExit, listener);
    },
  },
  config: {
    load: () => ipcRenderer.invoke(IpcChannel.ConfigLoad),
    save: (config) => ipcRenderer.invoke(IpcChannel.ConfigSave, config),
  },
  dialog: {
    pickFolder: () => ipcRenderer.invoke(IpcChannel.DialogPickFolder),
  },
  app: {
    versions: () => ipcRenderer.invoke(IpcChannel.AppVersions),
    setDirtyCount: (count) => ipcRenderer.send(IpcChannel.AppSetDirty, count),
  },
  shell: {
    reveal: (path) => ipcRenderer.invoke(IpcChannel.ShellReveal, path),
  },
  git: {
    status: (dir) => ipcRenderer.invoke(IpcChannel.GitStatus, dir),
    sync: (dir) => ipcRenderer.invoke(IpcChannel.GitSync, dir),
    stage: (dir, paths) => ipcRenderer.invoke(IpcChannel.GitStage, dir, paths),
    stageAll: (dir) => ipcRenderer.invoke(IpcChannel.GitStageAll, dir),
    unstage: (dir, paths) => ipcRenderer.invoke(IpcChannel.GitUnstage, dir, paths),
    commit: (dir, message) => ipcRenderer.invoke(IpcChannel.GitCommit, dir, message),
    fetch: (dir) => ipcRenderer.invoke(IpcChannel.GitFetch, dir),
    pull: (dir) => ipcRenderer.invoke(IpcChannel.GitPull, dir),
    push: (dir) => ipcRenderer.invoke(IpcChannel.GitPush, dir),
    diff: (dir, path, staged) => ipcRenderer.invoke(IpcChannel.GitDiff, dir, path, staged),
  },
  project: {
    peacockColor: (root) => ipcRenderer.invoke(IpcChannel.PeacockColor, root),
    setPeacockColor: (root, color) => ipcRenderer.invoke(IpcChannel.PeacockWrite, root, color),
  },
  fs: {
    listDir: (dir) => ipcRenderer.invoke(IpcChannel.FsListDir, dir),
    readFile: (path) => ipcRenderer.invoke(IpcChannel.FsReadFile, path),
    writeFile: (path, content) => ipcRenderer.invoke(IpcChannel.FsWriteFile, path, content),
    watchDir: (dir) => ipcRenderer.send(IpcChannel.FsWatchDir, dir),
    unwatchDir: (dir) => ipcRenderer.send(IpcChannel.FsUnwatchDir, dir),
    onChanged: (cb) => {
      const listener = (_e: IpcRendererEvent, dir: string, name: string | null): void => cb(dir, name);
      ipcRenderer.on(IpcChannel.FsChanged, listener);
      return () => ipcRenderer.removeListener(IpcChannel.FsChanged, listener);
    },
  },
  clipboard: {
    readText: () => ipcRenderer.invoke(IpcChannel.ClipboardRead),
    writeText: (text) => ipcRenderer.invoke(IpcChannel.ClipboardWrite, text),
  },
};

contextBridge.exposeInMainWorld('nterm', api);
