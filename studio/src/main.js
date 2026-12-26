// Saint Teh Studio — coquille Windows (Electron)
// Rôle : ouvrir la fenêtre, autoriser le micro, demander confirmation à la fermeture
// si le projet n'est pas sauvegardé. Tout le logiciel vit dans index.html (Web Audio).
const { app, BrowserWindow, session, Menu, ipcMain, dialog, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// protocole app:// : origine propre (nécessaire pour l'AudioWorklet du micro et les sélecteurs de fichiers)
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// latence audio la plus basse possible côté Chromium
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Anciennes versions : "Saint Teh Studio vX.exe" --app="...\\[old] Saint Teh Studio v0.2.0\\app.asar"
// → la coquille actuelle sert l'interface de l'ancienne version (Electron lit l'intérieur des .asar comme un dossier).
const argApp = (process.argv.find((a) => a.startsWith('--app=')) || '').slice(6).replace(/^"|"$/g, '');
const ROOT = argApp && fs.existsSync(argApp) ? path.resolve(argApp) : __dirname;
let VERSION = app.getVersion();
try { VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch (_) {}
const OLD = ROOT !== __dirname;

let dirty = false;
ipcMain.on('dirty', (_e, v) => { dirty = !!v; });

/* ---------- journal.txt : à côté de l'exe (dossier SAINT TEH STUDIO) ----------
   Écriture groupée toutes les 500 ms. Au-delà de 512 Ko → renommé journal-precedent.txt. */
const LOG_DIR = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const LOG = path.join(LOG_DIR, 'journal.txt'), LOG_OLD = path.join(LOG_DIR, 'journal-precedent.txt');
let logBuf = [];
const stamp = () => { const d = new Date(), p = (n, l = 2) => String(n).padStart(l, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`; };
function log(level, msg) { logBuf.push(`${stamp()} [${level}] ${msg}`); }
function flushLog() {
  if (!logBuf.length) return;
  const txt = logBuf.join('\r\n') + '\r\n'; logBuf = [];
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 512 * 1024) { try { fs.rmSync(LOG_OLD, { force: true }); } catch (_) {} fs.renameSync(LOG, LOG_OLD); }
    fs.appendFileSync(LOG, txt, 'utf8');
  } catch (_) { /* dossier en lecture seule : on n'empêche pas le logiciel de tourner */ }
}
setInterval(flushLog, 500);
ipcMain.on('log', (_e, level, msg) => log(String(level).slice(0, 8), String(msg).slice(0, 4000)));
process.on('uncaughtException', (err) => { log('CRASH', 'processus principal : ' + (err.stack || err)); flushLog(); });

let mainWin = null;
function createWindow() {
  const win = mainWin = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: '#0e0f10', title: `Saint Teh Studio v${VERSION}${OLD ? ' — ancienne version' : ''}`, autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') }
  });
  win.loadURL('app://studio/index.html');
  win.on('page-title-updated', (e) => e.preventDefault());   // garder le numéro de version dans la barre de titre
  win.webContents.on('render-process-gone', (_e, d) => { log('CRASH', `moteur de rendu arrêté : ${d.reason} (code ${d.exitCode})`); flushLog(); });
  win.webContents.on('unresponsive', () => log('ALERTE', 'fenêtre ne répond plus'));
  win.webContents.on('responsive', () => log('INFO', 'fenêtre répond à nouveau'));
  win.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Quitter sans sauvegarder', 'Annuler'], defaultId: 1, cancelId: 1,
      title: 'Saint Teh Studio', message: 'Le projet a des modifications non sauvegardées.', detail: 'Quitter quand même ?'
    });
    if (r !== 0) e.preventDefault();
  });
  // F12 : outils de dev, F11 : plein écran
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') win.webContents.toggleDevTools();
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

/* Enregistrer / ouvrir un fichier : le navigateur d'Electron refuse l'écriture directe (createWritable),
   on passe donc par les vraies boîtes de dialogue Windows et on écrit nous-mêmes. */
ipcMain.handle('save-file', async (_e, { name, data, filters, path: known }) => {
  try {
    let file = known && fs.existsSync(path.dirname(known)) ? known : null;
    if (!file) {
      const r = await dialog.showSaveDialog(mainWin, { defaultPath: name, filters, properties: ['createDirectory', 'showOverwriteConfirmation'] });
      if (r.canceled || !r.filePath) return { canceled: true };
      file = r.filePath;
    }
    fs.writeFileSync(file, Buffer.from(data));
    log('INFO', `fichier écrit : ${file} (${Buffer.from(data).length} octets)`);
    return { path: file, name: path.basename(file) };
  } catch (err) { log('ERREUR', 'écriture : ' + (err.stack || err)); return { error: String(err.message || err) }; }
});
/* filet de sécurité : copie automatique du projet dans le dossier du logiciel */
const AUTO = () => path.join(LOG_DIR, 'recuperation-auto.ststudio');
ipcMain.handle('autosave', async (_e, data) => {
  try { if (data === null) { fs.rmSync(AUTO(), { force: true }); return { ok: true }; }
    fs.writeFileSync(AUTO(), Buffer.from(data)); return { ok: true, path: AUTO() };
  } catch (err) { log('ERREUR', 'copie auto : ' + err); return { error: String(err.message || err) }; }
});
ipcMain.handle('autosave-read', async () => {
  try { if (!fs.existsSync(AUTO())) return null;
    const st = fs.statSync(AUTO()), buf = fs.readFileSync(AUTO());
    return { when: st.mtimeMs, bytes: st.size, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  } catch (_) { return null; }
});
ipcMain.handle('open-file', async (_e, { filters }) => {
  try {
    const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const buf = fs.readFileSync(r.filePaths[0]);
    return { path: r.filePaths[0], name: path.basename(r.filePaths[0]), data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  } catch (err) { log('ERREUR', 'lecture : ' + (err.stack || err)); return { error: String(err.message || err) }; }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) return new Response('interdit', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const ok = (p) => ['media', 'audioCapture', 'microphone', 'speaker-selection'].includes(p);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(ok(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ok(perm));
  log('INFO', `=== démarrage Saint Teh Studio v${VERSION}${OLD ? ' (ancienne version : ' + ROOT + ')' : ''} · Electron ${process.versions.electron} · Windows ${require('os').release()} · ${require('os').cpus()[0].model.trim()} · RAM ${Math.round(require('os').totalmem() / 1073741824)} Go ===`);
  createWindow();
  setTimeout(checkUpdate, 4000);
});
/* ---------- MISE À JOUR AUTOMATIQUE (GitHub Pages) ----------
   Au démarrage : lit https://gregoose92.github.io/Sainteh/studio/latest.json = {version, file, size, sha256}.
   Si la version est plus récente : télécharge l'interface, vérifie taille + empreinte SHA-256,
   l'écrit en resources/app.asar.new. Elle s'installe à la fermeture (applyPendingUpdate), même mécanisme qu'avant.
   Sans Internet ou en cas d'erreur : rien ne change, le logiciel tourne normalement. */
const UPD = 'https://gregoose92.github.io/Sainteh/studio/';
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
function tell(msg) { try { const w = BrowserWindow.getAllWindows()[0]; if (w) w.webContents.executeJavaScript(`typeof status==='function'&&status(${JSON.stringify(msg)},9000)`).catch(() => {}); } catch (_) {} }
async function checkUpdate() {
  if (OLD || !app.isPackaged) return;
  try {
    const r = await net.fetch(UPD + 'latest.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const L = await r.json();
    if (!L || !L.version || !newer(L.version, VERSION)) { log('INFO', `mise à jour : à jour (v${VERSION}, en ligne v${L && L.version})`); return; }
    const nxt = path.join(path.dirname(__dirname), 'app.asar.new');
    log('INFO', `mise à jour : v${L.version} disponible, téléchargement…`);
    const b = await net.fetch(UPD + L.file + '?t=' + Date.now(), { cache: 'no-store' }); if (!b.ok) throw new Error('HTTP ' + b.status);
    const buf = Buffer.from(await b.arrayBuffer());
    const sha = require('crypto').createHash('sha256').update(buf).digest('hex');
    if (buf.length !== L.size || sha !== L.sha256) throw new Error(`fichier abîmé (${buf.length} o)`);
    fs.writeFileSync(nxt, buf);
    log('INFO', `mise à jour : v${L.version} prête, installée à la fermeture`);
    tell(`Mise à jour v${L.version} téléchargée : elle s'installera quand tu fermeras Studio.`);
  } catch (err) { log('INFO', 'mise à jour : vérification impossible (' + err.message + ')'); }
}
/* Mise à jour en attente : si resources/app.asar.new existe, on l'applique À LA FERMETURE
   (le fichier n'est plus relu à ce moment). La nouvelle version est là au prochain lancement. */
function applyPendingUpdate() {
  if (OLD) return;
  process.noAsar = true;   // manipuler app.asar comme un fichier ordinaire (sinon Electron le lit comme un dossier)
  try {
    const dir = path.dirname(__dirname), cur = path.join(dir, 'app.asar'), nxt = path.join(dir, 'app.asar.new');
    if (!fs.existsSync(nxt) || fs.statSync(nxt).size < 1000) return;
    // garde UNIQUEMENT la version précédente : "[old] Saint Teh Studio vX" (app.asar + Lancer vX.cmd) à côté de l'exe
    try {
      const top = path.dirname(dir);
      fs.readdirSync(top).filter((n) => /^\[old\] Saint Teh Studio v/.test(n)).forEach((n) => fs.rmSync(path.join(top, n), { recursive: true, force: true }));
      const od = path.join(top, `[old] Saint Teh Studio v${VERSION}`); fs.mkdirSync(od, { recursive: true });
      fs.copyFileSync(cur, path.join(od, 'app.asar'));
      fs.writeFileSync(path.join(od, `Lancer v${VERSION}.cmd`), `@echo off\r\nrem relance l'ancienne version v${VERSION} avec le moteur actuel\r\nfor %%F in ("%~dp0..\\Saint Teh Studio*.exe") do (start "" "%%~fF" --app="%~dp0app.asar" & exit /b)\r\n`);
    } catch (e) { log('ERREUR', 'archivage [old] : ' + e); }
    fs.copyFileSync(nxt, cur);                       // réécriture du contenu (le renommage est refusé par Windows)
    fs.rmSync(nxt, { force: true });
    log('INFO', 'mise à jour appliquée pour le prochain démarrage');
  } catch (err) { log('ERREUR', 'mise à jour : ' + err); }
}
app.on('will-quit', () => { applyPendingUpdate(); flushLog(); });
app.on('window-all-closed', () => { log('INFO', '=== fermeture ==='); flushLog(); app.quit(); });
