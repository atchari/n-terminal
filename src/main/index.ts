import { app, BrowserWindow, Menu, shell } from 'electron';
import { join } from 'node:path';
import { registerIpc } from './ipc';
import { flushConfigSync } from './store';

let mainWindow: BrowserWindow | undefined;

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
  void app.whenReady().then(() => {
    // No application menu: its hidden mnemonics/accelerators (Alt+V = View, Alt+F = File,
    // Ctrl+W = close, ...) would swallow keys that must reach the shell — e.g. Alt+V is
    // Claude Code's image-paste key on Windows.
    Menu.setApplicationMenu(null);
    // Same id as electron-builder's appId so taskbar grouping/pinning matches the installed app.
    app.setAppUserModelId('dev.nterminal.app');
    const ptys = registerIpc(() => mainWindow);

    // Kill every PTY before quitting so no shells/claude processes are left behind.
    app.on('before-quit', () => {
      ptys.killAll();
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
