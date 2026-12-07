// Overlay UI: renders the state pushed by main.js (see preload.js for the bridge).
const $ = (id) => document.getElementById(id);
let state = null;

const THEME_VARS = { bg: '--solid', text: '--text', muted: '--muted', accent: '--accent', ok: '--ok', warn: '--warn', crit: '--crit', font: '--font' };
const findTheme = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

function applyTheme(id) {
  const theme = findTheme(id);
  const root = document.documentElement.style;
  for (const [key, cssVar] of Object.entries(THEME_VARS)) {
    if (theme[key]) root.setProperty(cssVar, theme[key]);
    else root.removeProperty(cssVar);
  }
  return theme;
}

// Swatch = theme background with its accent as a diagonal half.
$('swatches').innerHTML = THEMES.map((t) =>
  `<button class="swatch" data-theme="${t.id}" title="${t.name}"
     style="background:linear-gradient(135deg, ${t.bg} 50%, ${t.accent} 50%)"></button>`).join('');

function renderThemePicker() {
  const current = findTheme(state && state.theme);
  document.querySelectorAll('.swatch').forEach((el) => el.classList.toggle('active', el.dataset.theme === current.id));
  $('theme-name').textContent = current.name;
}

// Hovering a swatch previews the theme; leaving restores the saved one.
let previewTheme = null;
$('swatches').addEventListener('mouseover', (e) => {
  const sw = e.target.closest('.swatch');
  if (!sw) return;
  previewTheme = sw.dataset.theme;
  $('theme-name').textContent = applyTheme(previewTheme).name;
});
$('swatches').addEventListener('mouseleave', () => {
  previewTheme = null;
  applyTheme(state && state.theme);
  renderThemePicker();
});
$('swatches').addEventListener('click', (e) => {
  const sw = e.target.closest('.swatch');
  if (sw) window.overlay.setTheme(sw.dataset.theme);
});
$('theme-btn').onclick = () => {
  const open = $('themes').classList.toggle('hidden') === false;
  $('theme-btn').classList.toggle('active', open);
  reportHeight();
};

const LABELS = {
  session: 'Sessão atual (5h)',
  weekly_all: 'Semanal — todos os modelos',
  weekly_opus: 'Semanal — Opus',
  weekly_sonnet: 'Semanal — Sonnet',
  weekly_oauth_apps: 'Semanal — apps OAuth',
  weekly_cowork: 'Semanal — Cowork',
};
const GROUPS = { session: 'Sessão', weekly: 'Semanal' };
const AGENT_STATES = {
  question: { label: 'Pergunta', cls: 'ask' },
  permission: { label: 'Permissão', cls: 'ask' },
  done: { label: 'Concluído', cls: 'done' },
  working: { label: 'Trabalhando', cls: 'busy' },
};

// scope looks like { model: { display_name }, surface } — either part may be null.
function scopeName(scope) {
  if (!scope) return '';
  if (typeof scope === 'string') return scope;
  const name = (v) => (v && typeof v === 'object' ? v.display_name || v.name || v.id : v) || '';
  return [name(scope.model), name(scope.surface)].filter(Boolean).join(' · ');
}

function labelFor(l) {
  const scope = scopeName(l.scope);
  if (l.kind === 'weekly_scoped' && scope) return `Semanal — ${scope}`;
  if (LABELS[l.kind]) return LABELS[l.kind] + (scope ? ` (${scope})` : '');
  const pretty = String(l.kind).replace(/_/g, ' ').replace(/^weekly /, 'Semanal — ');
  return pretty.charAt(0).toUpperCase() + pretty.slice(1) + (scope ? ` (${scope})` : '');
}

// Prefer the generic `limits` list (what /usage renders); fall back to the named windows.
function limitsFrom(d) {
  if (Array.isArray(d.limits) && d.limits.length) return d.limits;
  const named = [
    ['five_hour', 'session', 'session'],
    ['seven_day', 'weekly_all', 'weekly'],
    ['seven_day_opus', 'weekly_opus', 'weekly'],
    ['seven_day_sonnet', 'weekly_sonnet', 'weekly'],
  ];
  return named
    .filter(([k]) => d[k])
    .map(([k, kind, group]) => ({ kind, group, percent: d[k].utilization ?? 0, resets_at: d[k].resets_at }));
}

function level(l) {
  const p = Number(l.percent) || 0;
  if (l.severity === 'critical' || l.severity === 'exceeded' || p >= 90) return 'crit';
  if (l.severity === 'warning' || p >= 70) return 'warn';
  return '';
}

function fmtCountdown(iso) {
  if (!iso) return '';
  let ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'resetando…';
  const d = Math.floor(ms / 864e5); ms %= 864e5;
  const h = Math.floor(ms / 36e5); ms %= 36e5;
  const m = Math.floor(ms / 6e4);
  const s = Math.floor((ms % 6e4) / 1000);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function fmtResetAt(iso) {
  const t = new Date(iso);
  const sameDay = t.toDateString() === new Date().toDateString();
  const time = t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `hoje ${time}`;
  return t.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ` ${time}`;
}

function fmtMoney(minor, exp, cur) {
  if (minor == null) return '—';
  const v = minor / Math.pow(10, exp ?? 2);
  try { return v.toLocaleString('pt-BR', { style: 'currency', currency: cur || 'USD' }); }
  catch { return v.toFixed(2); }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function limitHtml(l) {
  const pct = Math.max(0, Math.min(100, Number(l.percent) || 0));
  const locked = l.locked_reason ? `<span class="badge">bloqueado</span>` : '';
  const reset = l.resets_at
    ? `Reseta em <span data-countdown="${esc(l.resets_at)}">${fmtCountdown(l.resets_at)}</span> · ${fmtResetAt(l.resets_at)}`
    : 'Sem reset agendado';
  return `
    <div class="limit">
      <div class="limit-row">
        <span class="limit-name">${esc(labelFor(l))}${locked}</span>
        <span class="limit-pct">${Math.round(pct)}%</span>
      </div>
      <div class="bar"><i class="${level(l)}" style="width:${pct}%"></i></div>
      <div class="limit-sub">${reset}</div>
    </div>`;
}

function extraHtml(d) {
  const ex = d.extra_usage;
  const sp = d.spend;
  if (!(ex && ex.is_enabled) && !(sp && sp.enabled)) return '';
  let html = `<div class="section-title">Uso extra</div>`;
  if (sp && sp.used) {
    const used = fmtMoney(sp.used.amount_minor, sp.used.exponent, sp.used.currency);
    const limit = sp.limit ? fmtMoney(sp.limit.amount_minor, sp.limit.exponent, sp.limit.currency) : null;
    const pct = Math.max(0, Math.min(100, Number(sp.percent) || 0));
    html += `
      <div class="limit">
        <div class="limit-row"><span class="limit-name">Créditos usados</span><span class="limit-pct">${used}${limit ? ` / ${limit}` : ''}</span></div>
        ${limit ? `<div class="bar"><i class="${level(sp)}" style="width:${pct}%"></i></div>` : ''}
        ${sp.balance ? `<div class="limit-sub">Saldo: ${fmtMoney(sp.balance.amount_minor, sp.balance.exponent, sp.balance.currency)}</div>` : ''}
      </div>`;
  } else if (ex) {
    const dp = ex.decimal_places ?? 2;
    const used = ex.used_credits != null ? fmtMoney(ex.used_credits, dp, ex.currency) : '—';
    const limit = ex.monthly_limit != null ? fmtMoney(ex.monthly_limit, dp, ex.currency) : null;
    const pct = Math.max(0, Math.min(100, Number(ex.utilization) || 0));
    html += `
      <div class="limit">
        <div class="limit-row"><span class="limit-name">Créditos do mês</span><span class="limit-pct">${used}${limit ? ` / ${limit}` : ''}</span></div>
        ${limit ? `<div class="bar"><i class="${pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : ''}" style="width:${pct}%"></i></div>` : ''}
        ${ex.spend_limit_reached ? `<div class="limit-sub" style="color:var(--crit)">Limite de gastos atingido</div>` : ''}
      </div>`;
  }
  return html;
}

function fmtSince(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)}h`;
}

function agentTitle(a) {
  const lines = [a.cwd || a.project];
  if (a.message) lines.push(a.message);
  if (a.state !== 'working') lines.push('Clique para dispensar');
  return lines.join('\n');
}

function agentsHtml(list) {
  if (!list.length) return '';
  return `<div class="section-title">Claude Code</div>` + list.map((a) => {
    const st = AGENT_STATES[a.state];
    return `
      <div class="agent ${st.cls}" ${a.state !== 'working' ? `data-dismiss="${esc(a.id)}"` : ''} title="${esc(agentTitle(a))}">
        <span class="agent-dot"></span>
        <span class="agent-name">${esc(a.project)}</span>
        <span class="agent-state">${st.label}</span>
        <span class="agent-time" data-since="${Number(a.ts) || 0}">${fmtSince(a.ts)}</span>
      </div>`;
  }).join('');
}

function render() {
  if (!state) return;
  const agents = state.agents || [];
  const d = state.data;
  applyTheme(previewTheme || state.theme);
  if (!previewTheme) renderThemePicker();
  $('full').classList.toggle('hidden', state.compact);
  $('compact').classList.toggle('hidden', !state.compact);

  $('refresh').classList.toggle('spin', !!state.fetching);
  $('pause').classList.toggle('on', state.paused);
  $('pause-label').textContent = state.paused ? 'Pausado' : 'Pausar';
  $('interval').value = String(state.intervalSec);
  $('interval').disabled = state.paused;
  $('mini-paused').classList.toggle('hidden', !state.paused);

  if (d && d.plan) {
    $('plan').textContent = d.plan;
    $('plan').classList.remove('hidden');
  }

  let html = '';
  if (state.paused) html += `<div class="msg paused">Atualização pausada — mostrando os últimos dados obtidos.</div>`;
  if (state.error) html += `<div class="msg error">${esc(state.error)}</div>`;
  html += agentsHtml(agents);

  const limits = d ? limitsFrom(d) : [];
  if (!d && !state.error) html += `<div class="limit-sub" style="padding:14px 0">Carregando…</div>`;
  const groups = {};
  for (const l of limits) (groups[l.group || 'other'] ||= []).push(l);
  for (const [g, items] of Object.entries(groups)) {
    html += `<div class="section-title">${esc(GROUPS[g] || g)}</div>`;
    html += items.map(limitHtml).join('');
  }
  if (d) html += extraHtml(d);
  $('content').innerHTML = html;

  // Minimized: session + weekly bars
  const session = limits.find((l) => l.kind === 'session');
  const weekly = limits.find((l) => l.kind === 'weekly_all') || limits.find((l) => l.group === 'weekly');
  $('mini').innerHTML = [['S', session], ['W', weekly]]
    .filter(([, l]) => l)
    .map(([tag, l]) => {
      const pct = Math.max(0, Math.min(100, Number(l.percent) || 0));
      return `<div class="mini-row" title="${esc(labelFor(l))} — reseta em ${fmtCountdown(l.resets_at)}">
        <span class="mini-label">${tag}</span>
        <div class="bar"><i class="${level(l)}" style="width:${pct}%"></i></div>
        <span class="mini-pct">${Math.round(pct)}%</span>
      </div>`;
    }).join('') || `<div class="mini-row" style="color:var(--muted)">${state.error ? 'Erro ao obter dados' : 'Carregando…'}</div>`;

  // Minimized: one dot for sessions waiting on the user (questions win over "done").
  const waiting = agents.filter((a) => a.state !== 'working');
  const flag = $('mini-agent');
  flag.className = `agent-flag ${waiting.length ? AGENT_STATES[waiting[0].state].cls : 'hidden'}`;
  flag.title = waiting.map((a) => `${a.project} — ${AGENT_STATES[a.state].label}`).join('\n') + '\nClique para expandir';

  tick();
  reportHeight();
}

function tick() {
  document.querySelectorAll('[data-countdown]').forEach((el) => {
    el.textContent = fmtCountdown(el.dataset.countdown);
  });
  document.querySelectorAll('[data-since]').forEach((el) => {
    el.textContent = fmtSince(Number(el.dataset.since));
  });
  if (state && state.lastFetchAt) {
    const s = Math.round((Date.now() - state.lastFetchAt) / 1000);
    $('updated').textContent = s < 60 ? `há ${s}s` : `há ${Math.floor(s / 60)} min`;
    $('updated').title = 'Última atualização: ' + new Date(state.lastFetchAt).toLocaleTimeString('pt-BR');
  }
}

function reportHeight() {
  if (state && !state.compact) window.overlay.reportHeight($('panel').getBoundingClientRect().height);
}

window.overlay.onState((s) => { state = s; render(); });
// Soft two-note chime, much quieter than the Windows system beep.
let audio = null;
function chime() {
  try {
    audio = audio || new AudioContext();
    const t0 = audio.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const t = t0 + i * 0.12;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  } catch {}
}

window.overlay.onAgentAlert((withChime) => {
  const panel = $('panel');
  panel.classList.remove('alert');
  void panel.offsetWidth; // restart the animation
  panel.classList.add('alert');
  if (withChime) chime();
});
$('panel').addEventListener('animationend', (e) => {
  if (e.target === $('panel')) $('panel').classList.remove('alert');
});
setInterval(tick, 1000);

$('content').onclick = (e) => {
  const row = e.target.closest('[data-dismiss]');
  if (row) window.overlay.dismissAgent(row.dataset.dismiss);
};
$('mini-agent').onclick = () => window.overlay.setCompact(false);

$('refresh').onclick = () => window.overlay.refresh();
$('minimize').onclick = () => window.overlay.setCompact(true);
$('expand').onclick = () => window.overlay.setCompact(false);
$('close').onclick = () => window.overlay.hide();
$('pause').onclick = () => window.overlay.setPaused(!state.paused);
$('interval').onchange = (e) => window.overlay.setInterval(e.target.value);
