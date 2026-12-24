#!/usr/bin/env node
/**
 * Converts the web HTML version of the app into the offline Windows desktop version:
 * - Removes the "Завантажити додаток" (PC download) button, its styles, handler, and help/tour mentions
 * - Removes web-only manifest link and disables PWA Service Worker registration
 * - Embeds the generated app icon as an inline PNG favicon
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const srcHtmlPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(rootDir, 'src', 'vebvidomist_seredniy_bal_ta_statystyka.html');
const outHtmlPath = path.join(rootDir, 'app', 'index.html');
const faviconPath = path.join(rootDir, 'src-tauri', 'icons', '32x32.png');

if (!fs.existsSync(srcHtmlPath)) {
  console.error(`Source HTML not found: ${srcHtmlPath}`);
  process.exit(1);
}

let html = fs.readFileSync(srcHtmlPath, 'utf8');

// 1. Replace manifest link with embedded inline PNG favicon (100% offline, no 404)
const faviconB64 = fs.existsSync(faviconPath)
  ? fs.readFileSync(faviconPath).toString('base64')
  : '';
const faviconTag = faviconB64
  ? `  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconB64}" />`
  : '';

html = html.replace(
  /^\s*<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"\s*\/>\r?\n?/m,
  faviconTag ? `${faviconTag}\n` : ''
);

// 2. Remove PC download button CSS rules
html = html.replace(
  /\r?\n?\s*\.btn-download-app-menu\s*\{[^}]*\}\r?\n\s*html\.dark\s+\.btn-download-app-menu\s*\{[^}]*\}\r?\n?/,
  '\n'
);

// 3. Remove the <button id="btn-download-app">...</button> element completely
const btnRegex = /\r?\n?\s*<button\s+id="btn-download-app"[\s\S]*?<\/button>\r?\n?/;
if (!btnRegex.test(html)) {
  console.warn('Warning: #btn-download-app button was not found in source HTML.');
} else {
  html = html.replace(btnRegex, '\n');
}

// 4. Remove DOWNLOAD_APP_URL from APP_DEFAULTS
html = html.replace(
  /\r?\n?\s*\/\/ Посилання для завантаження версії на ПК[^\n]*\r?\n\s*\/\/ Коли підготуєте інсталятор[^\n]*\r?\n\s*DOWNLOAD_APP_URL:\s*['"][^'"]*['"],?\r?\n?/,
  '\n'
);

// 5. Remove handleDownloadAppClick() function
html = html.replace(
  /\r?\n?function handleDownloadAppClick\(\)\s*\{[\s\S]*?\r?\n\}\r?\n?/,
  '\n'
);

// 6. Remove event listener binding for #btn-download-app
html = html.replace(
  /\r?\n?\s*document\.getElementById\(['"]btn-download-app['"]\)\.addEventListener\(['"]click['"],\s*handleDownloadAppClick\);\r?\n?/,
  '\n'
);

// 7. Update Help modal description (remove mention of "Завантажити додаток" for future Windows PC version)
html = html.replace(
  'Усі зміни автозберігаються в браузері (<code>localStorage</code> + знімки <code>IndexedDB</code>).',
  'Усі зміни автозберігаються локально на ПК (<code>localStorage</code> + знімки <code>IndexedDB</code>).'
);
html = html.replace(
  'повноекранний режим та кнопка <strong>«Завантажити додаток»</strong> (для майбутньої версії на Windows ПК).',
  'та повноекранний режим. Програма працює повністю автономно без доступу до інтернету.'
);

// 8. Update Quick Tour step (remove mention of downloading PC version)
html = html.replace(
  "title: 'Налаштування, дата, звук і додаток',",
  "title: 'Налаштування, дата та звук',"
);
html = html.replace(
  'розгорнути на весь екран, відкрити режим «для батьків» або завантажити версію для ПК.',
  'розгорнути на весь екран або відкрити режим «для батьків».'
);

// 9. Disable PWA Service Worker registration in desktop mode (avoid ./sw.js 404)
html = html.replace(
  /function registerServiceWorkerIfSupported\(\)\s*\{[\s\S]*?\r?\n\}/,
  `function registerServiceWorkerIfSupported() {
  // Desktop offline container: Service Worker is not needed
  return;
}`
);

// Sanity checks
const forbidden = ['btn-download-app', 'handleDownloadAppClick', 'DOWNLOAD_APP_URL', 'Завантажити додаток', 'завантажити версію для ПК'];
const remaining = forbidden.filter((token) => html.includes(token));
if (remaining.length > 0) {
  console.error('Desktop HTML still contains forbidden PC-download tokens:', remaining);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outHtmlPath), { recursive: true });
fs.writeFileSync(outHtmlPath, html, 'utf8');
console.log(`Prepared offline desktop HTML: ${outHtmlPath} (${html.length} chars)`);
