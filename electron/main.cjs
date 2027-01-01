const { app, BrowserWindow, ipcMain, protocol, safeStorage, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const path = require('node:path');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
};

let mainWindow = null;

function sendUpdaterStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdaterStatus({ state: 'checking', message: 'Đang kiểm tra bản cập nhật từ GitHub...' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdaterStatus({
      state: 'available',
      version: info.version,
      message: `Đã có phiên bản mới v${info.version}! Nhấn Tải về để cập nhật 1 chạm.`,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    sendUpdaterStatus({
      state: 'not-available',
      version: info.version,
      message: `Bạn đang dùng phiên bản mới nhất v${app.getVersion()}.`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdaterStatus({
      state: 'downloading',
      percent: Math.round(progress.percent),
      message: `Đang tải bản cập nhật... ${Math.round(progress.percent)}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdaterStatus({
      state: 'downloaded',
      version: info.version,
      percent: 100,
      message: `Đã tải xong v${info.version}! Nhấn Khởi động lại để cài đặt ngay.`,
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdaterStatus({
      state: 'error',
      message: `Không thể kiểm tra cập nhật tự động (${err?.message || 'lỗi mạng'}).`,
    });
  });

  ipcMain.handle('updater:check', async () => {
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      sendUpdaterStatus({
        state: 'error',
        message: err?.message || 'Lỗi kiểm tra cập nhật',
      });
    }
  });

  ipcMain.handle('updater:download', async () => {
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      sendUpdaterStatus({
        state: 'error',
        message: err?.message || 'Lỗi tải bản cập nhật',
      });
    }
  });

  ipcMain.handle('updater:install', async () => {
    autoUpdater.quitAndInstall(false, true);
  });

  // Encrypted Secret Storage via OS DPAPI / Keychain (safeStorage)
  ipcMain.handle('secret:encrypt', (_event, plainText) => {
    if (!plainText || typeof plainText !== 'string') return '';
    if (!safeStorage.isEncryptionAvailable()) return `plain:${plainText}`;
    const encrypted = safeStorage.encryptString(plainText);
    return `enc:${encrypted.toString('base64')}`;
  });

  ipcMain.handle('secret:decrypt', (_event, stored) => {
    if (!stored || typeof stored !== 'string') return '';
    if (stored.startsWith('plain:')) return stored.slice(6);
    if (stored.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
      try {
        return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
      } catch {
        return '';
      }
    }
    return stored;
  });
}

function registerAppProtocol() {
  const distDir = path.join(__dirname, '..', 'dist');
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let relPath = decodeURIComponent(url.pathname);
    if (relPath === '/' || relPath === '') relPath = '/index.html';

    const filePath = path.normalize(path.join(distDir, relPath));
    if (!filePath.startsWith(distDir) || !fs.existsSync(filePath)) {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'));
      return new Response(indexHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(filePath);
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': mime },
    });
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0e1013',
    title: 'ICTC SonicForge — AI Broadcast & Pro Audio FX Studio',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadURL('app://sonicforge/index.html');
  }
}

app.whenReady().then(() => {
  registerAppProtocol();
  setupAutoUpdater();

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture' || permission === 'speaker-selection') {
      callback(true);
    } else {
      callback(false);
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
