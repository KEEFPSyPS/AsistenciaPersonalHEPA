/**
 * Script de conversión de imágenes (uso puntual, no forma parte de la app).
 * Genera WebP optimizados y los íconos de la PWA a partir de los logos.
 *
 * Uso: node tools/optimize-images.mjs
 * Requiere `sharp` instalado con `npm install --no-save sharp`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const IMG = path.join(ROOT, 'img');
const OUT = path.join(ROOT, 'public', 'img');
const ICONS = path.join(OUT, 'icons');

const report = [];

async function ensureDirs() {
  await fs.mkdir(ICONS, { recursive: true });
}

async function toWebp(input, output, width, quality = 82) {
  const before = (await fs.stat(input)).size;
  await sharp(input)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality, effort: 6 })
    .toFile(output);
  const after = (await fs.stat(output)).size;
  report.push(`${path.basename(output)}: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(1)} KB (${width}px ancho)`);
}

/**
 * Ícono cuadrado con el logo centrado.
 * `safeZone` deja margen para el recorte circular de Android (maskable).
 */
async function toIcon(input, output, size, safeZone = 1) {
  const inner = Math.round(size * safeZone);
  const logo = await sharp(input)
    .resize({ width: inner, height: inner, fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(output);
  const after = (await fs.stat(output)).size;
  report.push(`${path.basename(output)}: ${(after / 1024).toFixed(1)} KB (${size}x${size})`);
}

async function main() {
  await ensureDirs();
  const logo = path.join(IMG, 'Logo_HEPA.png');

  await toWebp(logo, path.join(OUT, 'Logo_HEPA.webp'), 320);
  await toWebp(logo, path.join(OUT, 'Logo_HEPA@2x.webp'), 640);

  await toIcon(logo, path.join(ICONS, 'icon-192.png'), 192, 0.9);
  await toIcon(logo, path.join(ICONS, 'icon-512.png'), 512, 0.9);
  await toIcon(logo, path.join(ICONS, 'icon-maskable-192.png'), 192, 0.7);
  await toIcon(logo, path.join(ICONS, 'icon-maskable-512.png'), 512, 0.7);
  // Ícono para iOS/iPadOS (apple-touch-icon).
  await toIcon(logo, path.join(ICONS, 'apple-touch-icon-180.png'), 180, 0.92);

  console.log(report.join('\n'));
}

main().catch((error) => {
  console.error('Error optimizando imágenes:', error.message);
  process.exitCode = 1;
});
