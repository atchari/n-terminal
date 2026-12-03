import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import { join } from 'node:path';
import { registerIpc } from './ipc';
import type { IpcServices } from './ipc';
import { flushConfigSync } from './store';

let mainWindow: BrowserWindow | undefined;
let services: IpcServices | undefined;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 480,
    minHeight: 300,
    title: 'n-terminal',
    backgroundColor: '#1e1e1e',
    // Packaged builds take the icon from the exe (electron-builder embeds build/icon.ico).
    ...(app.isPackaged ? {} : { icon: join(app.getAppPath(), 'build', 'icon.png') }),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // Dev only: DevTools on Ctrl+Shift+I / F12 (the default menu that provided it is removed).
  if (!app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
        mainWindow?.webContents.toggleDevTools();
        e.preventDefault();
      }
    });
  }

  // Never navigate the app window; open external links in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());

  // Ask before closing when files have unsaved changes.
  let confirmedClose = false;
  mainWindow.on('close', (e) => {
    const dirty = services?.dirtyCount() ?? 0;
    if (confirmedClose || dirty === 0 || !mainWindow) {
      return;
    }
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Close without saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved changes',
      message: `${dirty} file(s) have unsaved changes.`,
      detail: 'Your changes will be lost if you close now.',
    });
    if (choice === 0) {
      confirmedClose = true;
    } else {
      e.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = undefined;
  });

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Launching n-terminal again (e.g. from the Start menu) brings the existing window forward.
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    // No application menu: its hidden mnemonics/accelerators (Alt+V = View, Alt+F = File,
    // Ctrl+W = close, ...) would swallow keys that must reach the shell — e.g. Alt+V is
    // Claude Code's image-paste key on Windows.
    Menu.setApplicationMenu(null);
    // Same id as electron-builder's appId so taskbar grouping/pinning matches the installed app.
    app.setAppUserModelId('dev.nterminal.app');
    services = registerIpc(() => mainWindow);
    const { ptys, watchers } = services;

    // Kill every PTY before quitting so no shells/claude processes are left behind.
    app.on('before-quit', () => {
      ptys.killAll();
      watchers.disposeAll();
      flushConfigSync();
    });
    app.on('window-all-closed', () => {
      ptys.killAll();
      flushConfigSync();
      app.quit();
    });

    createWindow();
  });
}
