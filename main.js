const { app, BrowserWindow, ipcMain, dialog, session, nativeTheme, shell, Menu } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { fileURLToPath } = require('url');
const { execFile } = require('child_process');

app.commandLine.appendSwitch('enable-smooth-scrolling');
if(!app.isPackaged && process.env.PDFVIEW_TEST_THEME) nativeTheme.themeSource = process.env.PDFVIEW_TEST_THEME;
app.enableSandbox();   // force OS-level sandbox on every renderer (present and future)

const APP_DIR = path.resolve(__dirname);
// Only file: URLs that resolve inside the app folder may be navigated to.
function isInsideApp(u){
  try{
    const p = path.resolve(fileURLToPath(u));
    return p === APP_DIR || p.startsWith(APP_DIR + path.sep);
  }catch(_){ return false; }
}

let mainWindow = null;
let pageReady = false;   // the page has loaded and listens for documents
let pendingFiles = pdfsFromArgv(process.argv);

function pdfsFromArgv(argv){ return argv.slice(1).filter(a => /\.pdf$/i.test(a)); }

const gotLock = app.requestSingleInstanceLock();
if(!gotLock){
  app.quit();
}else{
  app.on('second-instance', (_e, argv, workingDirectory) => {
    // a relative path belongs to the other process
    const files = pdfsFromArgv(argv).map(f => workingDirectory ? path.resolve(workingDirectory, f) : f);
    if(mainWindow){
      if(mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      openPdfs(files);
    }else pendingFiles.push(...files);
  });
  app.on('open-file', (e, p) => { e.preventDefault(); if(mainWindow) sendPdf(p); else pendingFiles.push(p); });

  app.whenReady().then(() => { hardenSession(); setMenu(); createWindow(); readWasm().catch(() => {}); });
  app.on('window-all-closed', () => { if(process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if(BrowserWindow.getAllWindows().length === 0) createWindow(); });
}

app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = (e, url) => { if(!url.startsWith('file:') || !isInsideApp(url)) e.preventDefault(); };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);   // catches meta/HTTP redirects that bypass will-navigate
});

function hardenSession(){
  const ses = session.defaultSession;
  // The viewer needs no web permissions (camera, mic, geolocation, notifications,
  // clipboard, etc.) — deny them all, both on request and on silent check.
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
}

// The document runs under the title bar: the native window controls sit on a pane
// of glass drawn by the page, so only their symbol colour follows the theme.
function windowControls(){
  return { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#F5F7FA' : '#0B0D12', height: 48 };
}
function groundColor(){ return nativeTheme.shouldUseDarkColors ? '#0B0D12' : '#DDE3EC'; }
nativeTheme.on('updated', () => {
  if(!mainWindow) return;
  mainWindow.setBackgroundColor(groundColor());
  mainWindow.setTitleBarOverlay(windowControls());
});

function testArguments(){
  if(app.isPackaged) return [];
  const out = [];
  if(process.env.PDFVIEW_TEST_ZOOM) out.push('--vp-test-zoom=' + process.env.PDFVIEW_TEST_ZOOM);
  if(process.env.PDFVIEW_TEST_CLASS) out.push('--vp-test-class=' + process.env.PDFVIEW_TEST_CLASS);
  return out;
}

// Electron's default menu brings shortcuts that hurt a viewer: Ctrl+R reloaded the
// window and lost the document. Only the ones that make sense stay; the bar itself
// is never shown.
function setMenu(){
  const dev = app.isPackaged ? [] : [{ role: 'toggleDevTools' }, { role: 'forceReload' }];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'ViewPDF', submenu: [
      { role: 'togglefullscreen', accelerator: 'F11' },
      // closes the tab; the page closes the window when no tab is left
      { label: 'Chiudi scheda', accelerator: 'Ctrl+W', click: () => { if(mainWindow) mainWindow.webContents.send('close-tab'); } },
      ...dev] }
  ]));
}

function createWindow(){
  mainWindow = new BrowserWindow({
    width: 1100, height: 800, minWidth: 480, minHeight: 360,
    backgroundColor: groundColor(), title: 'ViewPDF',
    titleBarStyle: 'hidden', titleBarOverlay: windowControls(),
    icon: path.join(__dirname, 'build', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: testArguments(),
      devTools: !app.isPackaged,            // DevTools only in development
      backgroundThrottling: false
    }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('viewer.html');
  mainWindow.webContents.on('did-start-loading', () => { pageReady = false; });
  mainWindow.webContents.on('did-finish-load', () => {
    pageReady = true;
    if(pendingFiles.length) openPdfs(pendingFiles.splice(0));
  });
  mainWindow.webContents.on('before-input-event', (e, input) => {
    if(input.type === 'keyDown' && input.key === 'Escape' && mainWindow.isFullScreen()){ mainWindow.setFullScreen(false); e.preventDefault(); }
  });
  mainWindow.on('closed', () => { mainWindow = null; pageReady = false; });
}

const MAX_BYTES = 500 * 1024 * 1024;   // hard limit: don't even read bigger files

// Files this window has opened: the only ones the page may ask to read again (engine
// crash / fallback), so no full copy of each file has to stay in RAM.
const openedPaths = new Set();
const pathKey = (p) => path.resolve(p).toLowerCase();

// Several files arrive together (multi-select, a second instance): one after the other,
// so their tabs keep the order they were given in.
async function openPdfs(files){ for(const f of files) await sendPdf(f); }

async function sendPdf(p){
  if(!p || !mainWindow) return;
  // the page is not listening yet: keep the file for when it has loaded
  if(!pageReady){ pendingFiles.push(p); return; }
  try{
    const st = await fs.stat(p);
    if(st.size > MAX_BYTES){
      mainWindow.webContents.send('pdf-error', `File troppo grande: ${Math.round(st.size / 1048576)} MB (massimo ${Math.round(MAX_BYTES / 1048576)} MB).`);
      return;
    }
    mainWindow.webContents.send('pdf-opening', path.basename(p));   // the progress bar starts before the read
    const data = await fs.readFile(p);
    openedPaths.add(pathKey(p));
    mainWindow.webContents.send('pdf-bytes', path.basename(p), data, path.resolve(p));
  }catch(e){
    console.error('read pdf failed:', e);
    mainWindow.webContents.send('pdf-error', `Non riesco a leggere «${path.basename(p)}». Controlla che il file esista e non sia aperto altrove.`);
  }
}

ipcMain.handle('reread-pdf', async (_e, p) => {
  if(typeof p !== 'string' || !openedPaths.has(pathKey(p))) return null;
  try{
    const st = await fs.stat(p);
    if(st.size > MAX_BYTES) return null;
    return await fs.readFile(p);
  }catch(e){ return null; }
});
ipcMain.on('close-window', () => { if(mainWindow) mainWindow.close(); });

// pdfium.wasm is shipped as a plain file and handed to the renderer over IPC:
// under file:// fetch() is blocked and the CSP has connect-src 'none', so this
// is the only clean path — and it avoids bundling the wasm as base64 (smaller
// bundles, faster startup, one copy on disk instead of two inlined ones).
// The read starts at app startup (see whenReady below), so by the time the
// renderer asks for it the promise has usually already resolved — warmup ~0ms.
let wasmPromise = null;
function readWasm(){
  if(!wasmPromise){
    wasmPromise = fs.readFile(path.join(__dirname, 'pdfium.wasm'))
      .catch(err => { wasmPromise = null; throw err; });
  }
  return wasmPromise;
}
ipcMain.handle('get-wasm', () => readWasm());

// ---------- default PDF app ----------
// Windows lets only the user choose a default app. Like a browser, ViewPDF reads the
// current choice and opens its own page in Settings, where the user confirms it.
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;   // "Non ora" stays quiet for 30 days
const prefsPath = () => path.join(app.getPath('userData'), 'prefs.json');
async function readPrefs(){
  try{ return JSON.parse(await fs.readFile(prefsPath(), 'utf8')); }catch(_){ return {}; }
}
function regValue(key, name){
  return new Promise(resolve => {
    execFile('reg', ['query', key, '/v', name], { windowsHide: true }, (err, out) => {
      if(err) return resolve(null);
      const m = String(out).match(new RegExp(name + '\\s+REG_\\w+\\s+(.+)'));
      resolve(m ? m[1].trim() : null);
    });
  });
}
async function currentPdfProgId(){
  const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf\\';
  return await regValue(base + 'UserChoiceLatest\\ProgId', 'ProgId') || await regValue(base + 'UserChoice', 'ProgId');
}
ipcMain.handle('default-status', async () => {
  const testing = !app.isPackaged && process.env.PDFVIEW_TEST_DEFAULT;
  if(process.platform !== 'win32' || (!app.isPackaged && !testing)) return { supported: false, isDefault: false, snoozed: false };
  const isDefault = testing ? testing === 'yes' : /viewpdf/i.test(await currentPdfProgId() || '');
  const { defaultSnoozedAt = 0 } = await readPrefs();
  return { supported: true, isDefault, snoozed: Date.now() - defaultSnoozedAt < SNOOZE_MS };
});
ipcMain.handle('default-open', async () => {
  const param = await regValue('HKLM\\Software\\RegisteredApplications', 'ViewPDF') ? '?registeredAppMachine=ViewPDF'
    : await regValue('HKCU\\Software\\RegisteredApplications', 'ViewPDF') ? '?registeredAppUser=ViewPDF' : '';
  await shell.openExternal('ms-settings:defaultapps' + param);
});
ipcMain.handle('default-snooze', async () => {
  const prefs = await readPrefs();
  prefs.defaultSnoozedAt = Date.now();
  await fs.writeFile(prefsPath(), JSON.stringify(prefs));
});

ipcMain.handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if(!r.canceled && r.filePaths.length) openPdfs(r.filePaths);
});
