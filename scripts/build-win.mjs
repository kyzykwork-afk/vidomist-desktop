#!/usr/bin/env node
/**
 * Builds an antivirus-friendly unpacked Windows x64 portable package for
 * "Калькулятор середнього балу" using official Electron binaries (no UPX,
 * no PyInstaller, no self-extracting %TEMP% SFX packers).
 *
 * Output:
 *   dist/Vidomist-Windows-x64/        (ready-to-run Windows folder)
 *   dist/Vidomist-Windows-x64.zip     (shareable archive for colleagues)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const ELECTRON_VERSION = process.env.ELECTRON_VERSION || '44.13.3';
const ELECTRON_ZIP_NAME = `electron-v${ELECTRON_VERSION}-win32-x64.zip`;
const ELECTRON_DOWNLOAD_URL = `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/${ELECTRON_ZIP_NAME}`;

const EXE_NAME = 'Vidomist.exe';
const PACKAGE_DIR_NAME = 'Vidomist-Windows-x64';
const APP_VERSION = [1, 0, 0, 0];

const cacheDir = path.join(rootDir, '.cache');
const distDir = path.join(rootDir, 'dist');
const outDir = path.join(distDir, PACKAGE_DIR_NAME);
const zipOutPath = path.join(distDir, `${PACKAGE_DIR_NAME}.zip`);

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function downloadElectronZip() {
  ensureDir(cacheDir);
  const cachedZip = path.join(cacheDir, ELECTRON_ZIP_NAME);
  if (fs.existsSync(cachedZip) && fs.statSync(cachedZip).size > 50_000_000) {
    console.log(`Using cached Electron runtime: ${cachedZip}`);
    return cachedZip;
  }
  console.log(`Downloading official Electron v${ELECTRON_VERSION} (win32-x64)...`);
  const tmpZip = cachedZip + '.part';
  execFileSync(
    'curl',
    ['-fL', '--retry', '3', '--progress-bar', '-o', tmpZip, ELECTRON_DOWNLOAD_URL],
    { stdio: 'inherit' }
  );
  fs.renameSync(tmpZip, cachedZip);
  return cachedZip;
}

/**
 * Computes and writes the exact Windows PE Optional Header CheckSum
 * (equivalent to imagehlp!CheckSumMappedFile) so the patched executable
 * passes strict PE integrity verification.
 */
function updatePeChecksum(buffer) {
  const peOffset = buffer.readUInt32LE(0x3c);
  if (buffer.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error('Invalid PE header signature');
  }
  const optionalHeaderOffset = peOffset + 24;
  const checksumOffset = optionalHeaderOffset + 64;

  // Zero existing checksum before calculation
  buffer.writeUInt32LE(0, checksumOffset);

  let sum = 0;
  const len = buffer.length;
  for (let i = 0; i < len; i += 2) {
    const word = i + 1 < len ? buffer.readUInt16LE(i) : buffer[i];
    sum += word;
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  const finalChecksum = (sum + len) >>> 0;

  buffer.writeUInt32LE(finalChecksum, checksumOffset);
  return finalChecksum;
}

function patchExecutableResources(exePath, icoPath) {
  console.log(`Embedding icon and VersionInfo into ${path.basename(exePath)}...`);
  const exeData = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  // 1. Replace application icon group
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    iconFile.icons.map((item) => item.data)
  );

  // 2. Update Windows VersionInfo metadata
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList[0] || ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(...APP_VERSION, 1033);
  vi.setProductVersion(...APP_VERSION, 1033);
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      FileDescription: 'Калькулятор середнього балу та статистика',
      ProductName: 'Відомість — Середній бал та статистика',
      CompanyName: 'КЗО Апостолівський ЦППРК ДОР',
      LegalCopyright: '© Кизик Дмитро Олександрович',
      OriginalFilename: EXE_NAME,
      InternalName: 'Vidomist',
      FileVersion: APP_VERSION.slice(0, 3).join('.'),
      ProductVersion: APP_VERSION.slice(0, 3).join('.'),
    }
  );
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  const patchedBuffer = Buffer.from(exe.generate());
  const checksum = updatePeChecksum(patchedBuffer);
  fs.writeFileSync(exePath, patchedBuffer);
  console.log(`PE resources updated cleanly (CheckSum=0x${checksum.toString(16).toUpperCase().padStart(8, '0')})`);
}

function writeColleagueGuide(targetDir) {
  const guide = [
    '====================================================================',
    '  КАЛЬКУЛЯТОР СЕРЕДНЬОГО БАЛУ ТА СТАТИСТИКА (Автономна версія ПК)',
    '====================================================================',
    '',
    '1. ЯК ЗАПУСТИТИ ПРОГРАМУ:',
    '   - Розпакуйте весь архів у зручну папку (наприклад, D:\\Vidomist',
    '     або Документи\\Vidomist). Не запускайте програму прямо зсередини',
    '     відкритого ZIP-архіву.',
    `   - Відкрийте папку і запустіть файл ${EXE_NAME}.`,
    '   - Для зручності створіть ярлик на Робочому столі:',
    `     натисніть правою кнопкою миші на ${EXE_NAME} ->`,
    '     «Надіслати» -> «Робочий стіл (створити ярлик)».',
    '',
    '2. АВТОНОМНА РОБОТА БЕЗ ІНТЕРНЕТУ:',
    '   - Програма працює на 100% без підключення до інтернету.',
    '   - Усі групи, оцінки, налаштування та автознімки зберігаються',
    '     локально на вашому ПК (у профілі користувача Windows).',
    '   - Режим флешки (portable): якщо потрібно зберігати дані прямо',
    `     поруч із програмою, створіть порожній файл portable.txt біля ${EXE_NAME}`,
    '     — усі дані зберігатимуться у папці data.',
    '',
    '3. ПРО АНТИВІРУС ТА WINDOWS SMARTSCREEN:',
    '   - Програма запакована у відкритому (незашифрованому) форматі',
    '     на базі офіційного середовища Electron/Chromium, без',
    '     саморозпаковних пакувальників і без доступу до мережі,',
    '     тому антивіруси не блокують її роботу.',
    '   - Якщо файл завантажувався з інтернету, при ПЕРШОМУ запуску',
    '     Windows може показати стандартне вікно SmartScreen',
    '     («Windows захистила ваш ПК») через відсутність платного',
    '     комерційного сертифіката підпису. Натисніть «Докладніше» ->',
    '     «Все одно виконати» (потрібно зробити лише один раз).',
    '   - Або перед розпакуванням натисніть ПКМ по .zip-архіву ->',
    '     «Властивості» -> поставте галочку «Розблокувати» -> «ОК».',
    '',
    'Розробник: Кизик Дмитро Олександрович',
    'КЗО «Апостолівський центр підготовки та перепідготовки',
    'робітничих кадрів» ДОР',
    '',
  ].join('\r\n');

  // Write with UTF-8 BOM so Windows Notepad renders Ukrainian Cyrillic perfectly
  fs.writeFileSync(path.join(targetDir, 'ІНСТРУКЦІЯ.txt'), '\uFEFF' + guide, 'utf8');
}

function main() {
  const htmlPath = path.join(rootDir, 'app', 'index.html');
  const icoPath = path.join(rootDir, 'assets', 'icon.ico');
  const pngPath = path.join(rootDir, 'assets', 'icon.png');

  if (!fs.existsSync(htmlPath)) {
    throw new Error('Missing app/index.html. Run `npm run prepare-html` first.');
  }
  if (!fs.existsSync(icoPath)) {
    throw new Error('Missing assets/icon.ico.');
  }

  const electronZip = downloadElectronZip();

  // Clean previous dist output
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(zipOutPath, { force: true });
  ensureDir(outDir);

  console.log('Extracting Electron runtime...');
  execFileSync('unzip', ['-q', electronZip, '-d', outDir], { stdio: 'inherit' });

  // Remove unused default Electron app & keep only Ukrainian + English locales to reduce archive size
  const defaultAsar = path.join(outDir, 'resources', 'default_app.asar');
  if (fs.existsSync(defaultAsar)) fs.rmSync(defaultAsar, { force: true });

  const localesDir = path.join(outDir, 'locales');
  if (fs.existsSync(localesDir)) {
    const keepLocales = new Set(['uk.pak', 'en-US.pak', 'en-GB.pak']);
    for (const file of fs.readdirSync(localesDir)) {
      if (!keepLocales.has(file)) {
        fs.rmSync(path.join(localesDir, file), { force: true });
      }
    }
  }

  // Rename electron.exe -> Vidomist.exe and embed custom icon + VersionInfo
  const origExe = path.join(outDir, 'electron.exe');
  const targetExe = path.join(outDir, EXE_NAME);
  fs.renameSync(origExe, targetExe);
  patchExecutableResources(targetExe, icoPath);

  // Copy application code cleanly into resources/app/ (unpacked & transparent for antivirus scanners)
  const appDestDir = path.join(outDir, 'resources', 'app');
  ensureDir(path.join(appDestDir, 'app'));
  ensureDir(path.join(appDestDir, 'assets'));

  const runtimePkg = {
    name: 'vidomist-desktop',
    version: '1.0.0',
    description: 'Калькулятор середнього балу та статистика',
    author: 'Кизик Дмитро Олександрович',
    main: 'main.js',
  };
  fs.writeFileSync(path.join(appDestDir, 'package.json'), JSON.stringify(runtimePkg, null, 2) + '\n', 'utf8');
  fs.copyFileSync(path.join(rootDir, 'main.js'), path.join(appDestDir, 'main.js'));
  fs.copyFileSync(path.join(rootDir, 'preload.js'), path.join(appDestDir, 'preload.js'));
  fs.copyFileSync(htmlPath, path.join(appDestDir, 'app', 'index.html'));
  fs.copyFileSync(icoPath, path.join(appDestDir, 'assets', 'icon.ico'));
  if (fs.existsSync(pngPath)) {
    fs.copyFileSync(pngPath, path.join(appDestDir, 'assets', 'icon.png'));
  }

  // Write friendly Ukrainian colleague guide
  writeColleagueGuide(outDir);

  // Create final ZIP archive
  console.log(`Creating shareable archive ${zipOutPath}...`);
  execFileSync('zip', ['-r', '-q', zipOutPath, PACKAGE_DIR_NAME], {
    cwd: distDir,
    stdio: 'inherit',
  });

  const zipSizeMb = (fs.statSync(zipOutPath).size / (1024 * 1024)).toFixed(1);
  console.log(`\nDONE! Windows x64 package ready:`);
  console.log(`  Folder:  ${outDir}`);
  console.log(`  Archive: ${zipOutPath} (${zipSizeMb} MB)`);
}

main();
