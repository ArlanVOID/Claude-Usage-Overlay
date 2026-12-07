// Overlay color themes, shared by the renderer (index.html) and the tray menu (main.js).
// Each theme defines only its base colors; borders, tracks, hovers and message tints
// are derived from them in index.html with color-mix().
const THEMES = [
  { id: 'claude', name: 'Claude', bg: '#181715', text: '#f2efe9', muted: '#a39e94', accent: '#d97757', ok: '#6fb98a', warn: '#e0b24f', crit: '#e5615a' },
  { id: 'claude-light', name: 'Claude Claro', bg: '#faf8f4', text: '#2b2723', muted: '#7a736a', accent: '#c4633f', ok: '#3f9b62', warn: '#b8860b', crit: '#d0443c' },
  { id: 'midnight', name: 'Meia-noite', bg: '#0f1626', text: '#e3e9f5', muted: '#8a97b0', accent: '#5b8def', ok: '#4fc3a1', warn: '#f0b44c', crit: '#ef5f6b' },
  { id: 'nord', name: 'Nord', bg: '#2e3440', text: '#eceff4', muted: '#9aa3b5', accent: '#88c0d0', ok: '#a3be8c', warn: '#ebcb8b', crit: '#bf616a' },
  { id: 'dracula', name: 'Dracula', bg: '#282a36', text: '#f8f8f2', muted: '#9ea3c0', accent: '#bd93f9', ok: '#50fa7b', warn: '#f1fa8c', crit: '#ff5555' },
  { id: 'solarized', name: 'Solarized', bg: '#002b36', text: '#eee8d5', muted: '#839496', accent: '#268bd2', ok: '#859900', warn: '#b58900', crit: '#dc322f' },
  { id: 'forest', name: 'Floresta', bg: '#14201a', text: '#e6efe7', muted: '#8fa596', accent: '#c9a227', ok: '#6cc08b', warn: '#e0b24f', crit: '#e06c5a' },
  { id: 'synthwave', name: 'Synthwave', bg: '#1a1033', text: '#f5e9ff', muted: '#a58fc7', accent: '#ff4fd8', ok: '#2de2e6', warn: '#ffd319', crit: '#ff3864' },
  { id: 'coffee', name: 'Café', bg: '#2a1f1a', text: '#f3e6d8', muted: '#b09a87', accent: '#c8915c', ok: '#9bbf7a', warn: '#e3b55b', crit: '#d9614c' },
  { id: 'terminal', name: 'Terminal', bg: '#0a0f0a', text: '#b8f5b8', muted: '#5f9a5f', accent: '#33ff66', ok: '#33ff66', warn: '#ffcc33', crit: '#ff4d4d', font: 'Consolas, "Cascadia Mono", monospace' },
  { id: 'sakura', name: 'Sakura', bg: '#fff5f7', text: '#4a2f38', muted: '#9b7883', accent: '#e0679a', ok: '#4caf7d', warn: '#d99a2b', crit: '#d9455f' },
  { id: 'ice', name: 'Gelo', bg: '#f2f6fb', text: '#1f2a37', muted: '#6b7a8c', accent: '#2f7de1', ok: '#2e9e6b', warn: '#c98a10', crit: '#d64545' },
  { id: 'contrast', name: 'Alto contraste', bg: '#000000', text: '#ffffff', muted: '#c8c8c8', accent: '#ffd400', ok: '#00e676', warn: '#ffd400', crit: '#ff3b30' },
];

if (typeof module !== 'undefined') module.exports = THEMES;
