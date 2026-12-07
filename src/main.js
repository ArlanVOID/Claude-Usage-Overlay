// Installed builds are also the Claude Code hook: record the event and exit before
// any window, tray or single-instance lock is created.
if (process.argv.includes('--overlay-hook')) require('../scripts/overlay-hook').run();

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SESSIONS_DIR, writeSession, removeSession } = require('../scripts/overlay-hook');
const claudeHooks = require('../scripts/install-hooks');

const THEMES = require('./themes');
const ASSETS_DIR =path.join(__dirname, '..', 'assets');
const USAGE_URL ='https://api.anthropic.com/api/oauth/usage';
const CREDENTIALS_PATH = path.join(
  process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
  '.credentials.json'
);

const FULL_SIZE = { width: 340, height: 420 };
const COMPACT_SIZE = { width: 250, height: 44 };

const settingsPath = path.join(app.getPath('userData'), 'overlay-settings.json');
const defaults = {
  x: null, y: null, compact: false, paused: false, intervalSec: 60, fullHeight: FULL_SIZE.height,
  agentAlerts: true, agentChime: true, theme: 'claude',
};
let settings = loadSettings();

// Claude Code sessions reported by scripts/overlay-hook.js.
const ATTENTION = new Set(['question', 'permission', 'done']);
const ACTIVITY_GRACE_MS = 2000;
const WORKING_STALE_MS = 20 * 60 * 1000;
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

let win = null;
let tray = null;
let timer = null;
// Last good response, kept on disk so a restart (or a 429 on the first fetch)
// still shows the most recent numbers instead of an empty panel.
const cachePath = path.join(app.getPath('userData'), 'usage-cache.json');
let { data: lastData = null, fetchedAt: lastFetchAt = null } = loadCache();
let lastError = null;
let fetching = false;
let backoffUntil = 0;
let agents = null;
let lastAgentsKey = '';
const dismissed = new Map();
let hooksInstalled = claudeHooks.isInstalled();
let trayAlert = false;

function loadSettings() {
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) };
  } catch {
    return { ...defaults };
  }
}

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch {
    return {};
  }
}

function saveCache() {
  try {
    fs.writeFileSync(cachePath, JSON.stringify({ data: lastData, fetchedAt: lastFetchAt }));
  } catch {}
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch {}
}

// Re-read the file on every fetch: Claude Code rotates the token and rewrites it.
function readToken() {
  const raw = fs.readFileSync(CREDENTIALS_PATH, 'utf8');
  const oauth = JSON.parse(raw).claudeAiOauth;
  if (!oauth || !oauth.accessToken) throw new Error('Login do Claude Code não encontrado.');
  return { token: oauth.accessToken, expiresAt: oauth.expiresAt, plan: oauth.subscriptionType };
}

async function fetchUsage({ force = false } = {}) {
  if (fetching) return;
  if (!force && Date.now() < backoffUntil) return;
  fetching = true;
  sendState();
  try {
    const { token, expiresAt, plan } = readToken();
    if (expiresAt && expiresAt < Date.now()) {
      throw new Error('Token expirado — abra o Claude Code para renovar o login.');
    }
    const res = await fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        'anthropic-beta': 'oauth-2025-04-20',
        'Content-Type': 'application/json',
      },
      // Never follow a redirect: the token must only ever reach USAGE_URL.
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after')) || 120;
      backoffUntil = Date.now() + retry * 1000;
      throw new Error(`Limite de requisições — tentando de novo em ${retry}s.`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Não autorizado — abra o Claude Code e faça login novamente.');
    }
    if (!res.ok) throw new Error(`Erro HTTP ${res.status}`);
    lastData = { ...(await res.json()), plan };
    lastError = null;
    lastFetchAt = Date.now();
    saveCache();
  } catch (err) {
    lastError = err.code === 'ENOENT' ? 'Arquivo de credenciais do Claude Code não encontrado.' : err.message;
  } finally {
    fetching = false;
    sendState();
    scheduleNext();
  }
}

// Fetch on the regular interval, but also right after the nearest reset so the
// overlay flips to the fresh window without waiting a full interval.
function scheduleNext() {
  clearTimeout(timer);
  if (settings.paused) return;
  let delay = settings.intervalSec * 1000;
  const resets = (lastData?.limits || [])
    .map((l) => Date.parse(l.resets_at))
    .filter((t) => t > Date.now());
  if (resets.length) delay = Math.min(delay, Math.min(...resets) - Date.now() + 5000);
  if (backoffUntil > Date.now()) delay = Math.max(delay, backoffUntil - Date.now());
  timer = setTimeout(() => fetchUsage(), Math.max(delay, 5000));
}

function loadAgents() {
  let files = [];
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith('.json'));
  } catch {}
  const next = new Map();
  for (const f of files) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), 'utf8'));
      if (Date.now() - s.ts > SESSION_MAX_AGE_MS) removeSession(s.sessionId);
      else next.set(s.sessionId, { ...s, activityAt: agents?.get(s.sessionId)?.activityAt });
    } catch {}
  }
  // Sessions already waiting when the overlay starts don't trigger an alert.
  const fresh = agents !== null && [...next.values()].some(
    (s) => ATTENTION.has(s.state) && agents.get(s.sessionId)?.ts !== s.ts
  );
  agents = next;
  if (fresh && settings.agentAlerts) {
    if (win && !win.isDestroyed()) win.webContents.send('agent-alert', settings.agentChime);
  }
  // Polling runs every few seconds; only re-render when the list changed.
  const key = JSON.stringify(visibleAgents());
  if (key !== lastAgentsKey) {
    lastAgentsKey = key;
    sendState();
  }
}

// Answering a question or a permission prompt writes to the transcript, which
// fires no hook of its own: treat that as Claude being back to work.
function checkAgentActivity() {
  if (!agents) return;
  for (const s of agents.values()) {
    if (!s.transcript) continue;
    try {
      s.activityAt = fs.statSync(s.transcript).mtimeMs;
    } catch {
      continue;
    }
    if (s.source === 'tool' && s.activityAt > s.ts + ACTIVITY_GRACE_MS) {
      writeSession({ ...s, activityAt: undefined, state: 'working', source: '', message: '', ts: Date.now() });
    }
  }
}

function watchAgents() {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  let debounce = null;
  try {
    fs.watch(SESSIONS_DIR, () => {
      clearTimeout(debounce);
      debounce = setTimeout(loadAgents, 100);
    });
  } catch {}
  // Polling backs up fs.watch and keeps "há X min" and stale sessions current.
  setInterval(() => {
    checkAgentActivity();
    loadAgents();
  }, 3000);
  loadAgents();
}

function visibleAgents() {
  if (!settings.agentAlerts || !agents) return [];
  const now = Date.now();
  const rank = { question: 0, permission: 0, done: 1, working: 2 };
  return [...agents.values()]
    .filter((s) =>
      s.state === 'working'
        ? now - Math.max(s.ts, s.activityAt || 0) < WORKING_STALE_MS
        : ATTENTION.has(s.state) && !(dismissed.get(s.sessionId) >= s.ts)
    )
    .map((s) => ({
      id: s.sessionId,
      state: s.state,
      ts: s.ts,
      project: s.cwd ? path.basename(s.cwd) : 'Claude Code',
      cwd: s.cwd || '',
      message: s.message || '',
    }))
    .sort((a, b) => rank[a.state] - rank[b.state] || b.ts - a.ts);
}

function sendState() {
  if (!win || win.isDestroyed()) return;
  const agentList = visibleAgents();
  win.webContents.send('state', {
    data: lastData,
    error: lastError,
    lastFetchAt,
    fetching,
    paused: settings.paused,
    compact: settings.compact,
    intervalSec: settings.intervalSec,
    theme: settings.theme,
    agents: agentList,
  });
  updateTrayMenu(agentList.filter((a) => a.state !== 'working').length);
}

function applyCompact() {
  const size = settings.compact ? COMPACT_SIZE : { width: FULL_SIZE.width, height: settings.fullHeight };
  win.setMinimumSize(1, 1);
  win.setSize(size.width, size.height);
  keepOnScreen();
}

function keepOnScreen() {
  const b = win.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  const x = Math.min(Math.max(b.x, area.x), area.x + area.width - b.width);
  const y = Math.min(Math.max(b.y, area.y), area.y + area.height - b.height);
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const size = settings.compact ? COMPACT_SIZE : { width: FULL_SIZE.width, height: settings.fullHeight };
  win = new BrowserWindow({
    ...size,
    x: settings.x ?? area.x + area.width - size.width - 20,
    y: settings.y ?? area.y + 20,
    icon: path.join(ASSETS_DIR, 'icon.png'),
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    maximizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      // The alert chime plays without the user having clicked the window.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  // 'screen-saver' keeps it above most fullscreen/borderless apps too.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  // The page is local and static: it never navigates, opens windows or asks for permissions.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-redirect', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, done) => done(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', keepOnScreen);

  win.on('moved', () => {
    const [x, y] = win.getPosition();
    settings.x = x;
    settings.y = y;
    saveSettings();
  });
  win.webContents.on('did-finish-load', sendState);
}

function toggleVisible() {
  if (win.isVisible()) win.hide();
  else {
    win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
  }
  updateTrayMenu();
}

function setPaused(paused) {
  settings.paused = paused;
  saveSettings();
  if (paused) clearTimeout(timer);
  else fetchUsage({ force: true });
  sendState();
}

function setCompact(compact) {
  settings.compact = compact;
  saveSettings();
  applyCompact();
  sendState();
}

function setIntervalSec(sec) {
  settings.intervalSec = sec;
  saveSettings();
  scheduleNext();
  sendState();
}

function setTheme(id) {
  if (!THEMES.some((t) => t.id === id)) return;
  settings.theme = id;
  saveSettings();
  sendState();
}

function setAgentSetting(key, value) {
  settings[key] = value;
  saveSettings();
  sendState();
}

function dismissAgent(id) {
  const s = agents?.get(id);
  if (s) dismissed.set(id, s.ts);
  sendState();
}

function setHooksInstalled(install) {
  try {
    if (install) claudeHooks.install();
    else claudeHooks.uninstall();
    hooksInstalled = claudeHooks.isInstalled();
    if (install) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Claude Usage',
        message: 'Hooks instalados no Claude Code.',
        detail: `Arquivo: ${claudeHooks.SETTINGS_PATH}\n\nSessões já abertas precisam ser reiniciadas para enviar avisos ao overlay.`,
      });
    }
  } catch (err) {
    dialog.showErrorBox('Claude Usage', err.message);
  }
  updateTrayMenu();
}

// The dot marks Claude Code sessions waiting for the user. PNGs (with @1.5x/@2x
// variants for high-DPI) are generated by `npm run icons`; nativeImage can't load SVG.
function trayIcon(alert = false) {
  return nativeImage.createFromPath(path.join(ASSETS_DIR, alert ? 'tray-alert.png' : 'tray.png'));
}

function updateTrayMenu(waiting = visibleAgents().filter((a) => a.state !== 'working').length) {
  if (!tray) return;
  if (trayAlert !== waiting > 0) {
    trayAlert = waiting > 0;
    tray.setImage(trayIcon(trayAlert));
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: win?.isVisible() ? 'Ocultar overlay' : 'Mostrar overlay', click: toggleVisible },
      { label: settings.compact ? 'Expandir' : 'Minimizar', click: () => setCompact(!settings.compact) },
      { type: 'separator' },
      { label: 'Atualizar agora', click: () => fetchUsage({ force: true }) },
      { label: 'Pausar atualização', type: 'checkbox', checked: settings.paused, click: (i) => setPaused(i.checked) },
      {
        label: 'Intervalo de atualização',
        submenu: INTERVALS.map((s) => ({
          label: s < 60 ? `${s} segundos` : `${s / 60} minuto${s > 60 ? 's' : ''}`,
          type: 'radio',
          checked: settings.intervalSec === s,
          click: () => setIntervalSec(s),
        })),
      },
      {
        label: 'Tema',
        submenu: THEMES.map((t) => ({
          label: t.name,
          type: 'radio',
          checked: settings.theme === t.id,
          click: () => setTheme(t.id),
        })),
      },
      {
        label: 'Iniciar com o Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        // A dev checkout runs the generic electron.exe, which needs the project path.
        click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: app.isPackaged ? [] : [app.getAppPath()] }),
      },
      { type: 'separator' },
      {
        label: 'Avisos do Claude Code',
        type: 'checkbox',
        checked: settings.agentAlerts,
        click: (i) => setAgentSetting('agentAlerts', i.checked),
      },
      {
        label: 'Som nos avisos',
        type: 'checkbox',
        checked: settings.agentChime,
        enabled: settings.agentAlerts,
        click: (i) => setAgentSetting('agentChime', i.checked),
      },
      {
        label: 'Hooks instalados no Claude Code',
        type: 'checkbox',
        checked: hooksInstalled,
        click: (i) => setHooksInstalled(i.checked),
      },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() },
    ])
  );
  const s = lastData?.five_hour?.utilization;
  tray.setToolTip(
    `Claude Usage${s != null ? ` — sessão ${Math.round(s)}%` : ''}${settings.paused ? ' (pausado)' : ''}` +
      (waiting ? `\n${waiting} sessão${waiting > 1 ? 'ões' : ''} aguardando você` : '')
  );
}

// Only messages from our own overlay page are accepted.
function onUi(channel, handler) {
  ipcMain.on(channel, (e, ...args) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
    if (!e.senderFrame || !e.senderFrame.url.startsWith('file://')) return;
    handler(...args);
  });
}

const INTERVALS = [30, 60, 120, 300, 600];
onUi('refresh', () => fetchUsage({ force: true }));
onUi('set-paused', (v) => setPaused(!!v));
onUi('set-compact', (v) => setCompact(!!v));
onUi('set-interval', (v) => INTERVALS.includes(Number(v)) && setIntervalSec(Number(v)));
onUi('set-theme', (id) => setTheme(String(id)));
onUi('dismiss-agent', (id) => dismissAgent(String(id)));
onUi('hide', () => toggleVisible());
onUi('quit', () => app.quit());
onUi('content-height', (h) => {
  if (!Number.isFinite(h)) return;
  const height = Math.max(120, Math.min(Math.ceil(h), 900));
  if (settings.compact || height === settings.fullHeight) return;
  settings.fullHeight = height;
  saveSettings();
  win.setSize(FULL_SIZE.width, height);
  keepOnScreen();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isVisible()) toggleVisible();
  });
  app.whenReady().then(() => {
    createWindow();
    tray = new Tray(trayIcon());
    tray.on('click', toggleVisible);
    updateTrayMenu();
    watchAgents();
    if (settings.paused) sendState();
    else fetchUsage({ force: true });
  });
  // Keep running in the tray even if the window is closed.
  app.on('window-all-closed', () => {});
}
