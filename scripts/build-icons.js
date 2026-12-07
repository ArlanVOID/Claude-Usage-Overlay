// Renders assets/logo.svg and assets/logo-small.svg into the PNG/ICO files the app
// and the launcher use. Run with `npm run icons` (needs Electron for SVG rendering).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const big = fs.readFileSync(path.join(ASSETS, 'logo.svg'), 'utf8');
const small = fs.readFileSync(path.join(ASSETS, 'logo-small.svg'), 'utf8');
const smallAlert = small.replace(' display="none"', '');

// Small sizes come from the simplified artwork so they stay legible.
const svgFor = (size) => (size <= 32 ? small : big);

async function render(win, svg, size) {
  const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = ${size};
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, ${size}, ${size});
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('svg load failed'));
    img.src = ${JSON.stringify(url)};
  })`);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

// ICO with PNG-compressed entries (supported since Windows Vista).
function buildIco(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, o);
    header.writeUInt8(size >= 256 ? 0 : size, o + 1);
    header.writeUInt16LE(1, o + 4);
    header.writeUInt16LE(32, o + 6);
    header.writeUInt32LE(png.length, o + 8);
    header.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<html><body></body></html>');

  const write = (file, buf) => {
    fs.writeFileSync(path.join(ROOT, file), buf);
    console.log('  ' + file);
  };

  write('logo.png', await render(win, big, 1024));
  write('assets/icon.png', await render(win, big, 256));

  const icoSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const entries = [];
  for (const size of icoSizes) entries.push({ size, png: await render(win, svgFor(size), size) });
  write('logo.ico', buildIco(entries));

  // Electron picks @1.5x/@2x automatically for high-DPI tray icons.
  for (const [name, svg] of [['tray', small], ['tray-alert', smallAlert]]) {
    write(`assets/${name}.png`, await render(win, svg, 16));
    write(`assets/${name}@1.5x.png`, await render(win, svg, 24));
    write(`assets/${name}@2x.png`, await render(win, svg, 32));
  }

  app.quit();
});
