import { app } from 'electron';
import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';

/**
 * Dev-only smoke test (never active in a packaged build):
 *   $env:THAITERM_SMOKE = "C:\path\shot.png"; npm start
 * Types a Thai echo command into the first PTY, saves a screenshot, then quits.
 */
export const SMOKE_PATH = !app.isPackaged ? process.env['THAITERM_SMOKE'] : undefined;

const SMOKE_COMMAND =
  'echo สวัสดีครับ ภาษาไทย; echo ที่บ้านทำตัวไม่ถูก; echo ทำงาน ดำน้ำ น้ำ ปั้น ฤๅษี; ' +
  "Write-Host ('ที่บ้านทำตัวไม่ถูก ทำงาน ดำน้ำ สวัสดีครับ ' * 8)\r";

export function runSmoke(win: BrowserWindow, write: (data: string) => void): void {
  if (!SMOKE_PATH) {
    return;
  }
  const out = SMOKE_PATH;
  setTimeout(() => write(SMOKE_COMMAND), 3000);
  setTimeout(() => {
    void win.webContents.capturePage().then((img) => {
      writeFileSync(out, img.toPNG());
      app.quit();
    });
  }, 6000);
}
