'use strict';

// Renders the Alias mark in both grey-scale variants to PNG (512 px) and
// ICO (16–256 px, PNG-compressed entries). Run with: npm run icons
//   assets/icon-dark.*  – for dark themes: light lines, no background
//   assets/icon-light.* – for light themes: dark lines, no background
// assets/icon.svg/.png/.ico are the dark variant (shortcut, installer).
// The mark is drawn in lines; small sizes get a heavier line so that it
// still covers about a pixel, large ones stay fine (strokeFor).

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const ASSETS = path.join(__dirname, '..', 'assets');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/** Line width in units of the 24 grid for an icon of `size` px. */
function strokeFor(size) {
  if (size <= 24) return 1.6;
  if (size <= 32) return 1.4;
  if (size <= 48) return 1.2;
  if (size <= 64) return 1.05;
  return 0.9;
}

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

app.whenReady().then(async () => {
  let source = '';
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<!doctype html><title>icons</title>');

  let svgText = '';
  const render = async (size) => {
    const sized = svgText.replace(/stroke-width="[d.]+"/, `stroke-width="${strokeFor(size)}"`);
    source = `data:image/svg+xml;base64,${Buffer.from(sized).toString('base64')}`;
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = ${size};
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, ${size}, ${size});
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('SVG could not be loaded'));
      img.src = ${JSON.stringify(source)};
    })`);
    return Buffer.from(dataUrl.split(',')[1], 'base64');
  };

  for (const variant of ['dark', 'light']) {
    const svg = fs.readFileSync(path.join(ASSETS, `icon-${variant}.svg`));
    svgText = svg.toString('utf8');
    const png = await render(512);
    const images = [];
    for (const size of ICO_SIZES) images.push({ size, png: await render(size) });
    const ico = buildIco(images);
    fs.writeFileSync(path.join(ASSETS, `icon-${variant}.png`), png);
    fs.writeFileSync(path.join(ASSETS, `icon-${variant}.ico`), ico);
    if (variant === 'dark') {
      fs.writeFileSync(path.join(ASSETS, 'icon.svg'), svg);
      fs.writeFileSync(path.join(ASSETS, 'icon.png'), png);
      fs.writeFileSync(path.join(ASSETS, 'icon.ico'), ico);
    }
  }

  console.log(`icon-dark/-light .png (512 px) and .ico (${ICO_SIZES.join(', ')} px) written to ${ASSETS}`);
  app.quit();
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
