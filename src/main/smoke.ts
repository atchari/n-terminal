import { app, clipboard } from 'electron';
import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';

/**
 * Dev-only smoke test (never active in a packaged build):
 *   $env:NTERM_SMOKE = "C:\path\shot.png"; npm start
 * Types a Thai echo command into the first PTY, saves a screenshot, then quits.
 */
export const SMOKE_PATH = !app.isPackaged ? process.env['NTERM_SMOKE'] : undefined;

const SMOKE_COMMAND =
  'echo สวัสดีครับ ภาษาไทย; echo ที่บ้านทำตัวไม่ถูก; echo ทำงาน ดำน้ำ น้ำ ปั้น ฤๅษี; ' +
  "Write-Host ('ที่บ้านทำตัวไม่ถูก ทำงาน ดำน้ำ สวัสดีครับ ' * 8)\r";

export function runSmoke(win: BrowserWindow, write: (data: string) => void): void {
  if (!SMOKE_PATH) {
    return;
  }
  const out = SMOKE_PATH;
  setTimeout(() => write(SMOKE_COMMAND), 3000);
  // Paste test: real Ctrl+Shift+V key events through the renderer's key handler.
  setTimeout(() => {
    clipboard.writeText('echo วางด้วยCtrlShiftVได้ PASTE_OK');
    win.webContents.focus();
    const mods: Electron.KeyboardInputEvent['modifiers'] = ['control', 'shift'];
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'V', modifiers: mods });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'V', modifiers: mods });
  }, 4500);
  setTimeout(() => write('\r'), 5000);
  setTimeout(() => {
    void win.webContents.capturePage().then((img) => {
      writeFileSync(out, img.toPNG());
      app.quit();
    });
  }, 6000);
}
