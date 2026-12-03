// Renders build/icon.svg to build/icon.png (1024) and build/icon.ico (16–256) using Electron's
// own Chromium, so no image libraries are needed.  Run:  npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SVG = path.join(ROOT, 'build', 'icon.svg');
// Sizes up to this use the simplified artwork (bigger marks, no cursor).
const SVG_SMALL = path.join(ROOT, 'build', 'icon-small.svg');
const SMALL_MAX = 24;
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const PREVIEW = process.argv.includes('--preview') ? process.argv[process.argv.indexOf('--preview') + 1] : undefined;

/** ICO container with PNG-encoded images (supported since Windows Vista). */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const svgLarge = fs.readFileSync(SVG, 'utf8');
  const svgSmall = fs.readFileSync(SVG_SMALL, 'utf8');

  const render = (size, svg = size <= SMALL_MAX ? svgSmall : svgLarge) =>
    win.webContents.executeJavaScript(`
      (async () => {
        const svg = ${JSON.stringify(svg)};
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await img.decode();
        await document.fonts.ready;
        const c = document.createElement('canvas');
        c.width = c.height = ${size};
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, ${size}, ${size});
        return c.toDataURL('image/png').split(',')[1];
      })()`);

  const png1024 = Buffer.from(await render(1024), 'base64');
  const images = [];
  for (const size of ICO_SIZES) {
    images.push({ size, png: Buffer.from(await render(size), 'base64') });
  }

  if (PREVIEW) {
    // Contact sheet for eyeballing: 1024 tile plus the small sizes at 1:1.
    fs.mkdirSync(PREVIEW, { recursive: true });
    fs.writeFileSync(path.join(PREVIEW, 'icon-1024.png'), png1024);
    for (const { size, png } of images) {
      fs.writeFileSync(path.join(PREVIEW, `icon-${size}.png`), png);
    }
  } else {
    fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), png1024);
    fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), buildIco(images));
    console.log('Wrote build/icon.png and build/icon.ico');
  }
  app.quit();
});
