'use strict';
// ─── Constants & State ─────────────────────────────────────────────────────────
const OUTBOX_KEY = 'cmvp_offline_outbox_v2';
const AUTH_KEY = 'cmvp_auth_v2';
let session = null;
const app = document.getElementById('app');

// ─── Utilities ─────────────────────────────────────────────────────────────────
function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatOvers(legal) {
  return `${Math.floor(legal / 6)}.${legal % 6}`;
}

function formatRR(runs, legal) {
  if (!legal) return '0.00';
  return ((runs * 6) / legal).toFixed(2);
}

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function roleBadgeClass(role) {
  const r = String(role || '').toLowerCase();
  if (r.includes('bat')) return 'badge-batter';
  if (r.includes('bowl')) return 'badge-bowler';
  if (r.includes('all')) return 'badge-all';
  if (r.includes('wk') || r.includes('keep')) return 'badge-wk';
  return '';
}

function matchTypeBadge(type) {
  const map = { T20: 'badge-t20', ODI: 'badge-odi', Test: 'badge-test', Custom: 'badge-custom' };
  return map[type] || 'badge-custom';
}

function ballDotClass(ball) {
  if (ball.is_wicket) return 'wicket';
  if (ball.runs_off_bat === 6) return 'six';
  if (ball.runs_off_bat === 4) return 'boundary';
  if (ball.extra_type === 'wide') return 'wide';
  if (ball.extra_type === 'no-ball') return 'noball';
  if (ball.runs_off_bat === 0) return 'dot';
  return `run-${ball.runs_off_bat}`;
}

function ballDotLabel(ball) {
  if (ball.is_wicket) return 'W';
  if (ball.extra_type === 'wide') return 'Wd';
  if (ball.extra_type === 'no-ball') return 'NB';
  if (ball.runs_off_bat === 0) return '·';
  return String(ball.runs_off_bat);
}

function commentaryClass(ball) {
  if (ball.is_wicket) return 'wicket';
  if (ball.runs_off_bat === 6) return 'six';
  if (ball.runs_off_bat === 4) return 'boundary';
  if (ball.extra_type) return 'extra';
  return '';
}

function skeletonList(n = 3, h = 80) {
  return Array(n).fill(`<div class="skel-line card" style="height:${h}px"></div>`).join('');
}

// ─── Toast ─────────────────────────────────────────────────────────────────────
let _toastTimer = null;
function toast(msg, type = 'success', duration = 2800) {
  const t = document.getElementById('toast');
  if (!t) return;
  const icons = { success: '✓', error: '✕', warning: '⚠', milestone: '★' };
  t.className = `toast ${type}`;
  t.innerHTML = `
    <div class="toast-body">
      <span class="toast-icon">${icons[type] || icons.success}</span>
      <span class="toast-text">${esc(msg)}</span>
    </div>
    <div class="toast-progress" style="animation-duration:${duration}ms"></div>`;
  t.classList.remove('hidden');
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.add('hidden'), duration + 200);
}

// ─── Auth ──────────────────────────────────────────────────────────────────────
function getAuth() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || '{}'); } catch { return {}; }
}
function setAuth(next) { localStorage.setItem(AUTH_KEY, JSON.stringify(next)); }

// ─── API ───────────────────────────────────────────────────────────────────────
async function api(url, options = {}) {
  const auth = getAuth();
  const headers = {
    'Content-Type': 'application/json',
    ...(auth.apiKey ? { 'x-api-key': auth.apiKey } : {}),
    ...(auth.role ? { 'x-role': auth.role } : {}),
    ...(auth.actor ? { 'x-actor': auth.actor } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ─── Offline queue ─────────────────────────────────────────────────────────────
function getOutbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch { return []; }
}
function setOutbox(items) { localStorage.setItem(OUTBOX_KEY, JSON.stringify(items)); }

function queueEvent(matchId, payload) {
  const outbox = getOutbox();
  outbox.push({
    matchId,
    clientEventId: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: 'ball.record',
    payload,
    createdAt: new Date().toISOString(),
  });
  setOutbox(outbox);
  return outbox.length;
}

async function syncMatchOutbox(matchId) {
  const outbox = getOutbox();
  const events = outbox.filter((e) => Number(e.matchId) === Number(matchId));
  if (!events.length) return { synced: 0, failed: 0 };
  const res = await api(`/api/matches/${matchId}/sync`, {
    method: 'POST',
    body: JSON.stringify({ events }),
  });
  const successIds = new Set(res.results.filter((r) => r.ok).map((r) => r.clientEventId));
  setOutbox(outbox.filter((e) => !successIds.has(e.clientEventId)));
  return {
    synced: res.results.filter((r) => r.ok).length,
    failed: res.results.filter((r) => !r.ok).length,
  };
}

// ─── Session ───────────────────────────────────────────────────────────────────
async function loadSession() {
  try { session = await api('/api/session'); } catch { session = null; }
}

// ─── Settings Drawer ───────────────────────────────────────────────────────────
function openSettings() {
  const drawer = document.getElementById('settingsDrawer');
  const overlay = document.getElementById('settingsOverlay');
  if (!drawer) return;
  const auth = getAuth();
  drawer.querySelector('#drRoleSelect').value = auth.role || 'viewer';
  drawer.querySelector('#drActorInput').value = auth.actor || '';
  drawer.querySelector('#drKeyInput').value = auth.apiKey || '';
  const info = drawer.querySelector('#drSessionInfo');
  if (info && session) {
    info.textContent = `Signed in as: ${session.actor || 'anonymous'} · Role: ${session.role || 'viewer'} · Perms: ${(session.permissions || []).join(', ')}`;
  }
  if (overlay) { overlay.hidden = false; overlay.style.display = 'flex'; }
  drawer.hidden = false;
  requestAnimationFrame(() => { drawer.style.transform = 'translateX(0)'; });
}

function closeSettings() {
  const drawer = document.getElementById('settingsDrawer');
  const overlay = document.getElementById('settingsOverlay');
  if (!drawer) return;
  drawer.style.transform = 'translateX(100%)';
  setTimeout(() => {
    drawer.hidden = true;
    if (overlay) { overlay.hidden = true; overlay.style.display = 'none'; }
  }, 300);
}

// ─── Router ────────────────────────────────────────────────────────────────────
function route() {
  const hash = window.location.hash || '#/';
  const parts = hash.slice(2).split('/').filter(Boolean);

  document.querySelectorAll('.nav-link').forEach((a) => {
    const r = a.dataset.route;
    const isActive = (parts[0] === r) || (!parts[0] && r === 'home');
    a.classList.toggle('active', isActive);
  });

  if (parts[0] === 'teams') return renderTeams();
  if (parts[0] === 'analytics') return renderAnalytics();
  if (parts[0] === 'matches' && parts[1]) return renderMatchDetail(parts[1]);
  if (parts[0] === 'matches') return renderMatches();
  return renderHome();
}

// ─── Home ──────────────────────────────────────────────────────────────────────
async function renderHome() {
  app.innerHTML = `<div class="page"><div class="skeleton-wrap">${skeletonList(3, 90)}</div></div>`;
  try {
    const [{ data: matches, total }, metrics] = await Promise.all([
      api('/api/matches?limit=12'),
      api('/api/metrics').catch(() => ({})),
    ]);

    const liveMatches = matches.filter((m) => m.status === 'LIVE');
    const completedMatches = matches.filter((m) => m.status === 'COMPLETED');

    app.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div>
            <h1 class="page-title">Dashboard</h1>
            <p class="page-subtitle">Live cricket scoring — fast, offline-safe.</p>
          </div>
          <a href="#/matches" class="btn btn-primary btn-sm">+ New Match</a>
        </div>

        <div class="hero-strip">
          <div class="hero-stat">
            <div class="hero-stat-icon">🏏</div>
            <div>
              <div class="hero-stat-num">${metrics.matches ?? total ?? 0}</div>
              <div class="hero-stat-label">Total Matches</div>
            </div>
          </div>
          <div class="hero-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-icon">📡</div>
            <div>
              <div class="hero-stat-num" style="color:var(--coral)">${metrics.liveMatches ?? liveMatches.length}</div>
              <div class="hero-stat-label">Live Now</div>
            </div>
          </div>
          <div class="hero-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-icon">⚾</div>
            <div>
              <div class="hero-stat-num">${metrics.balls ?? '—'}</div>
              <div class="hero-stat-label">Balls Bowled</div>
            </div>
          </div>
          <div class="hero-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-icon">👥</div>
            <div>
              <div class="hero-stat-num">${metrics.teams ?? '—'}</div>
              <div class="hero-stat-label">Teams</div>
            </div>
          </div>
        </div>

        ${liveMatches.length ? `
        <div class="section-header">
          <div class="section-title">Live Matches</div>
          <a href="#/matches" class="section-link">View all</a>
        </div>
        <div class="grid grid-auto mb-6">
          ${liveMatches.map(renderMatchCard).join('')}
        </div>` : ''}

        <div class="section-header">
          <div class="section-title">${liveMatches.length ? 'Recent Matches' : 'All Matches'}</div>
          <a href="#/matches" class="section-link">See all</a>
        </div>
        ${completedMatches.length || (!liveMatches.length && matches.length) ? `
        <div class="grid grid-auto">
          ${(completedMatches.length ? completedMatches : matches).map(renderMatchCard).join('')}
        </div>` : `
        <div class="empty-state">
          <div class="empty-icon">🏏</div>
          <div class="empty-title">No matches yet</div>
          <div class="empty-body">Create your first match to start scoring live cricket.</div>
          <a href="#/matches" class="btn btn-primary">Create Match</a>
        </div>`}
      </div>`;

    app.querySelectorAll('.match-card').forEach((card) => {
      card.onclick = () => { window.location.hash = `#/matches/${card.dataset.matchId}`; };
    });
  } catch (err) {
    app.innerHTML = `<div class="page"><div class="error-box">${esc(err.message)}</div></div>`;
  }
}

function renderMatchCard(m) {
  const isLive = m.status === 'LIVE';
  const score = m.score || {};
  const rr = score.legalBalls ? formatRR(score.total, score.legalBalls) : null;
  return `
    <div class="match-card ${isLive ? 'live-card' : ''}" data-match-id="${m.id}">
      <div class="match-card-top">
        <div class="match-card-teams">
          <div class="match-team-row">
            <span class="match-team-name">${esc(m.team_a_name)}</span>
            <span class="match-score-display">${score.total ?? 0}/${score.wickets ?? 0}</span>
          </div>
          <div class="match-vs">vs</div>
          <div class="match-team-row">
            <span class="match-team-name">${esc(m.team_b_name)}</span>
          </div>
        </div>
      </div>
      <div class="match-meta">
        ${isLive ? `<span class="live-badge"><span class="live-dot"></span>LIVE</span>` : `<span class="badge badge-done">Done</span>`}
        <span class="badge ${matchTypeBadge(m.match_type)}">${esc(m.match_type || 'T20')}</span>
        <span class="match-venue">${esc(m.venue || '')}</span>
        ${rr ? `<span style="color:var(--brand);font-size:var(--text-xs)">RR ${rr}</span>` : ''}
        <span style="color:var(--text-muted);font-size:var(--text-xs)">${formatOvers(score.legalBalls || 0)} / ${m.overs_limit} ov</span>
      </div>
    </div>`;
}

// ─── Teams ─────────────────────────────────────────────────────────────────────
async function renderTeams() {
  app.innerHTML = `<div class="page"><div class="skeleton-wrap">${skeletonList(2, 60)}</div></div>`;
  const canManage = session?.permissions?.includes('manage');

  try {
    const [teams, { data: players }] = await Promise.all([
      api('/api/teams'),
      api('/api/players/master?limit=100'),
    ]);

    app.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div>
            <h1 class="page-title">Teams & Players</h1>
            <p class="page-subtitle">Manage squads and player profiles.</p>
          </div>
        </div>
        ${canManage ? `
        <div class="grid grid-2 mb-6" style="gap:var(--sp-5)">
          <div class="card">
            <div class="card-title">Create Team</div>
            <div id="teamFormErr" class="error-box" style="display:none"></div>
            <form id="teamForm">
              <div class="form-group">
                <label class="form-label">Team Name</label>
                <input class="form-control" name="name" placeholder="e.g. Alpha XI" required />
              </div>
              <div class="form-footer">
                <button class="btn btn-primary" type="submit">Create Team</button>
              </div>
            </form>
          </div>
          <div class="card">
            <div class="card-title">Add Player Profile</div>
            <div id="playerFormErr" class="error-box" style="display:none"></div>
            <form id="playerForm">
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label">Name</label>
                  <input class="form-control" name="name" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Role</label>
                  <select class="form-control" name="role">
                    <option value="">Select role</option>
                    <option value="batsman">Batsman</option>
                    <option value="bowler">Bowler</option>
                    <option value="all-rounder">All-rounder</option>
                    <option value="wicket-keeper">Wicket-keeper</option>
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label">Batting Style</label>
                  <input class="form-control" name="battingStyle" placeholder="Right-hand bat" />
                </div>
                <div class="form-group">
                  <label class="form-label">Bowling Style</label>
                  <input class="form-control" name="bowlingStyle" placeholder="Right-arm fast" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Contact (optional)</label>
                <input class="form-control" name="contact" />
              </div>
              <div class="form-footer">
                <button class="btn btn-primary" type="submit">Add Player</button>
              </div>
            </form>
          </div>
        </div>` : ''}

        <div class="section-header">
          <div class="section-title">Teams (${teams.length})</div>
        </div>
        <div class="grid grid-auto mb-6" id="teamsList">
          ${teams.map((t) => `
            <div class="card">
              <div class="flex-between mb-4">
                <div class="flex-center gap-2">
                  <div class="avatar">${initials(t.name)}</div>
                  <strong>${esc(t.name)}</strong>
                </div>
                ${canManage ? `
                <form class="assign-form" data-team="${t.id}" style="display:flex;gap:var(--sp-2)">
                  <select class="form-control btn-sm" name="playerId" style="width:140px">
                    <option value="">Assign player</option>
                    ${players.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                  </select>
                  <button class="btn btn-secondary btn-sm" type="submit">+</button>
                </form>` : ''}
              </div>
              <div id="roster-${t.id}"><div class="skel-line short"></div></div>
            </div>
          `).join('') || '<div class="empty-state"><div class="empty-icon">👥</div><div class="empty-title">No teams yet</div></div>'}
        </div>

        <div class="section-header">
          <div class="section-title">Player Pool (${players.length})</div>
        </div>
        <div class="card">
          <table class="scorecard-table">
            <thead><tr><th>Name</th><th>Role</th><th>Batting</th><th>Bowling</th></tr></thead>
            <tbody>
              ${players.map((p) => `
                <tr>
                  <td><div class="flex-center gap-2"><div class="avatar" style="width:28px;height:28px;font-size:10px">${initials(p.name)}</div>${esc(p.name)}</div></td>
                  <td>${p.role ? `<span class="badge ${roleBadgeClass(p.role)}">${esc(p.role)}</span>` : '<span class="text-muted">—</span>'}</td>
                  <td class="text-muted text-sm">${esc(p.batting_style || '—')}</td>
                  <td class="text-muted text-sm">${esc(p.bowling_style || '—')}</td>
                </tr>`).join('') || '<tr><td colspan="4" class="empty-state">No players yet</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    // Load rosters
    teams.forEach((t) => loadRoster(t.id, players, canManage));

    if (canManage) {
      const teamFormErr = document.getElementById('teamFormErr');
      const playerFormErr = document.getElementById('playerFormErr');

      document.getElementById('teamForm').onsubmit = async (e) => {
        e.preventDefault();
        teamFormErr.style.display = 'none';
        try {
          await api('/api/teams', { method: 'POST', body: JSON.stringify({ name: e.target.name.value.trim() }) });
          toast('Team created');
          renderTeams();
        } catch (err) { teamFormErr.textContent = err.message; teamFormErr.style.display = 'block'; }
      };

      document.getElementById('playerForm').onsubmit = async (e) => {
        e.preventDefault();
        playerFormErr.style.display = 'none';
        const fd = new FormData(e.target);
        try {
          await api('/api/players/master', { method: 'POST', body: JSON.stringify({
            name: fd.get('name'), role: fd.get('role'), battingStyle: fd.get('battingStyle'),
            bowlingStyle: fd.get('bowlingStyle'), contact: fd.get('contact'),
          })});
          toast('Player added');
          e.target.reset();
          renderTeams();
        } catch (err) { playerFormErr.textContent = err.message; playerFormErr.style.display = 'block'; }
      };

      document.querySelectorAll('.assign-form').forEach((f) => {
        f.onsubmit = async (e) => {
          e.preventDefault();
          const playerId = Number(f.playerId.value);
          if (!playerId) return;
          try {
            await api(`/api/teams/${Number(f.dataset.team)}/players`, { method: 'POST', body: JSON.stringify({ playerId }) });
            toast('Player assigned');
            loadRoster(Number(f.dataset.team), players, canManage);
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    }
  } catch (err) {
    app.innerHTML = `<div class="page"><div class="error-box">${esc(err.message)}</div></div>`;
  }
}

async function loadRoster(teamId, players, canManage) {
  const box = document.getElementById(`roster-${teamId}`);
  if (!box) return;
  try {
    const roster = await api(`/api/players?teamId=${teamId}`);
    if (!roster.length) { box.innerHTML = '<p class="text-muted text-sm">No players assigned.</p>'; return; }
    box.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:6px">
      ${roster.map((p) => `
        <div style="display:flex;align-items:center;gap:4px;background:var(--bg-overlay);border:1px solid var(--border);border-radius:var(--r-full);padding:3px 10px 3px 4px;font-size:var(--text-xs)">
          <div class="avatar" style="width:22px;height:22px;font-size:9px">${initials(p.name)}</div>
          ${esc(p.name)}
          ${canManage ? `<button data-team="${teamId}" data-player="${p.id}" class="unassign-btn" style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:11px;padding:0 0 0 2px;line-height:1">×</button>` : ''}
        </div>`).join('')}
    </div>`;
    box.querySelectorAll('.unassign-btn').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/api/teams/${btn.dataset.team}/players/${btn.dataset.player}`, { method: 'DELETE' });
          toast('Player unassigned');
          loadRoster(teamId, players, canManage);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
  } catch { box.innerHTML = '<p class="text-muted text-sm">Error loading roster.</p>'; }
}

// ─── Matches ───────────────────────────────────────────────────────────────────
async function renderMatches() {
  app.innerHTML = `<div class="page"><div class="skeleton-wrap">${skeletonList(2, 60)}</div></div>`;
  try {
    const [teams, { data: matches }] = await Promise.all([api('/api/teams'), api('/api/matches?limit=50')]);
    const canScore = session?.permissions?.includes('score');

    app.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div>
            <h1 class="page-title">Matches</h1>
            <p class="page-subtitle">Manage and score cricket matches.</p>
          </div>
        </div>

        ${canScore ? `
        <div class="card mb-6">
          <div class="card-title">Create New Match</div>
          <div id="matchFormErr" class="error-box" style="display:none"></div>
          <form id="matchForm">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Team A (Batting)</label>
                <select class="form-control" name="teamAId" required>
                  <option value="">Select team</option>
                  ${teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Team B (Bowling)</label>
                <select class="form-control" name="teamBId" required>
                  <option value="">Select team</option>
                  ${teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Match Type</label>
                <select class="form-control" name="matchType" id="matchTypeSelect">
                  <option value="T20">T20 (20 overs)</option>
                  <option value="ODI">ODI (50 overs)</option>
                  <option value="Test">Test (unlimited)</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Overs</label>
                <input class="form-control" name="oversLimit" type="number" min="1" max="100" value="20" required />
              </div>
              <div class="form-group">
                <label class="form-label">Venue (optional)</label>
                <input class="form-control" name="venue" placeholder="e.g. Wankhede Stadium" />
              </div>
              <div class="form-group">
                <label class="form-label">Description (optional)</label>
                <input class="form-control" name="description" />
              </div>
            </div>
            <div class="form-footer">
              <button class="btn btn-primary" type="submit">Create Match</button>
            </div>
          </form>
        </div>` : ''}

        <div class="section-header">
          <div class="section-title">All Matches (${matches.length})</div>
        </div>
        ${matches.length ? `
        <div class="grid grid-auto">
          ${matches.map(renderMatchCard).join('')}
        </div>` : `
        <div class="empty-state">
          <div class="empty-icon">🏏</div>
          <div class="empty-title">No matches yet</div>
          <div class="empty-body">Create your first match above to start scoring.</div>
        </div>`}
      </div>`;

    app.querySelectorAll('.match-card').forEach((card) => {
      card.onclick = () => { window.location.hash = `#/matches/${card.dataset.matchId}`; };
    });

    if (canScore) {
      const matchTypeSelect = document.getElementById('matchTypeSelect');
      const oversInput = app.querySelector('[name="oversLimit"]');
      matchTypeSelect.onchange = () => {
        const map = { T20: 20, ODI: 50, Test: 90, Custom: '' };
        oversInput.value = map[matchTypeSelect.value] ?? 20;
      };

      const matchFormErr = document.getElementById('matchFormErr');
      document.getElementById('matchForm').onsubmit = async (e) => {
        e.preventDefault();
        matchFormErr.style.display = 'none';
        const fd = new FormData(e.target);
        try {
          const m = await api('/api/matches', { method: 'POST', body: JSON.stringify({
            teamAId: Number(fd.get('teamAId')), teamBId: Number(fd.get('teamBId')),
            oversLimit: Number(fd.get('oversLimit')), matchType: fd.get('matchType'),
            venue: fd.get('venue'), description: fd.get('description'),
          })});
          window.location.hash = `#/matches/${m.id}`;
        } catch (err) { matchFormErr.textContent = err.message; matchFormErr.style.display = 'block'; }
      };
    }
  } catch (err) {
    app.innerHTML = `<div class="page"><div class="error-box">${esc(err.message)}</div></div>`;
  }
}

// ─── Match Detail ──────────────────────────────────────────────────────────────
async function renderMatchDetail(matchId) {
  app.innerHTML = `<div class="page"><div class="skeleton-wrap">${skeletonList(3, 80)}</div></div>`;
  try {
    const data = await api(`/api/matches/${matchId}`);
    const { match, score, currentBatsmen, currentBowler, recentBalls } = data;
    const canScore = session?.permissions?.includes('score');
    const batting = data.teams?.battingPlayers || [];
    const bowling = data.teams?.bowlingPlayers || [];
    const pending = getOutbox().filter((e) => Number(e.matchId) === Number(matchId)).length;
    const isCompleted = match.status === 'COMPLETED';
    const rr = score.legalBalls ? formatRR(score.total, score.legalBalls) : '0.00';

    // Build overs timeline grouped by over
    const overGroups = new Map();
    [...recentBalls].reverse().forEach((ball) => {
      const legalUpToHere = recentBalls.filter((b) => b.ball_number <= ball.ball_number && b.legal_ball).length;
      const overNum = Math.max(1, Math.ceil(legalUpToHere / 6));
      if (!overGroups.has(overNum)) overGroups.set(overNum, []);
      overGroups.get(overNum).push(ball);
    });

    app.innerHTML = `
      <div class="page">
        <div class="flex-between mb-4 flex-wrap gap-2">
          <a href="#/matches" class="btn btn-ghost btn-sm">← Back</a>
          <div class="flex-center gap-2">
            <span class="badge ${matchTypeBadge(match.match_type)}">${esc(match.match_type || 'T20')}</span>
            ${match.venue ? `<span class="text-muted text-xs">${esc(match.venue)}</span>` : ''}
          </div>
        </div>

        <!-- Score Header -->
        <div class="score-header mb-4">
          <div class="score-header-top">
            <div class="score-team-block">
              <div class="score-team-name">${esc(match.team_a_name)} vs ${esc(match.team_b_name)}</div>
              <div class="score-runs">${score.total}<span class="wkts">/${score.wickets}</span></div>
              <div class="score-overs">${formatOvers(score.legalBalls)} / ${match.overs_limit} ov</div>
              <div class="score-rr">CRR: ${rr}</div>
            </div>
            <div>
              ${isCompleted
                ? '<span class="badge badge-done" style="font-size:var(--text-sm);padding:6px 14px">Completed</span>'
                : '<span class="live-badge"><span class="live-dot"></span>LIVE</span>'}
            </div>
          </div>
          <div class="score-meta">
            ${pending ? `<span style="color:var(--gold)">📤 ${pending} queued offline</span>` : ''}
            ${match.toss_decision ? `<span>Toss: ${esc(match.toss_decision)}</span>` : ''}
          </div>
        </div>

        <!-- In-play panels -->
        ${(currentBatsmen.striker || currentBatsmen.nonStriker) ? `
        <div class="inplay-grid mb-4">
          ${currentBatsmen.striker ? `
          <div class="inplay-card">
            <div class="inplay-label">Striker</div>
            <div class="inplay-name inplay-on-strike">${esc(currentBatsmen.striker.name)}</div>
            <div class="inplay-stats">
              <span><span class="inplay-stat-val">${currentBatsmen.striker.runs}</span><span class="inplay-stat-lbl">runs</span></span>
              <span><span class="inplay-stat-val">${currentBatsmen.striker.balls}</span><span class="inplay-stat-lbl">balls</span></span>
              <span><span class="inplay-stat-val">${currentBatsmen.striker.strikeRate}</span><span class="inplay-stat-lbl">SR</span></span>
            </div>
          </div>` : ''}
          ${currentBatsmen.nonStriker ? `
          <div class="inplay-card">
            <div class="inplay-label">Non-striker</div>
            <div class="inplay-name">${esc(currentBatsmen.nonStriker.name)}</div>
            <div class="inplay-stats">
              <span><span class="inplay-stat-val">${currentBatsmen.nonStriker.runs}</span><span class="inplay-stat-lbl">runs</span></span>
              <span><span class="inplay-stat-val">${currentBatsmen.nonStriker.balls}</span><span class="inplay-stat-lbl">balls</span></span>
              <span><span class="inplay-stat-val">${currentBatsmen.nonStriker.strikeRate}</span><span class="inplay-stat-lbl">SR</span></span>
            </div>
          </div>` : ''}
        </div>` : ''}

        ${currentBowler ? `
        <div class="inplay-card mb-4">
          <div class="inplay-label">Bowling — ${esc(currentBowler.name)}</div>
          <div class="inplay-stats">
            <span><span class="inplay-stat-val">${currentBowler.overs}</span><span class="inplay-stat-lbl">ov</span></span>
            <span><span class="inplay-stat-val">${currentBowler.runsConceded}</span><span class="inplay-stat-lbl">runs</span></span>
            <span><span class="inplay-stat-val">${currentBowler.wickets}</span><span class="inplay-stat-lbl">wkts</span></span>
            <span><span class="inplay-stat-val">${currentBowler.economy}</span><span class="inplay-stat-lbl">eco</span></span>
          </div>
        </div>` : ''}

        <!-- Ball timeline -->
        ${recentBalls.length ? `
        <div class="card mb-4">
          <div class="card-title">Recent Balls</div>
          <div class="overs-timeline">
            ${Array.from(overGroups.entries()).map(([overNum, balls]) => `
              <div class="over-group">
                <span class="over-label">Ov ${overNum}</span>
                <div class="ball-dots">
                  ${balls.map((b) => `<div class="ball-dot ${ballDotClass(b)}">${ballDotLabel(b)}</div>`).join('')}
                </div>
                <span class="over-runs">${balls.reduce((s, b) => s + b.runs_off_bat + b.extra_runs, 0)}</span>
              </div>`).join('')}
          </div>
        </div>` : ''}

        <!-- Scoring pad -->
        ${canScore && !isCompleted ? `
        <div class="card mb-4" id="scoringSection">
          <div class="card-title">Score Ball</div>
          <div id="scoringErr" class="error-box" style="display:none"></div>

          <div style="margin-bottom:var(--sp-3)">
            <label class="form-label">Bowler</label>
            <select class="form-control" id="bowlerId" style="max-width:200px">
              <option value="">Keep current</option>
              ${bowling.map((p) => `<option value="${p.id}" ${p.id === match.current_bowler_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>

          <div class="quick-pad">
            <button class="chip chip-dot preset" data-runs="0">0<span class="chip-sub">DOT</span></button>
            <button class="chip preset" data-runs="1">1</button>
            <button class="chip preset" data-runs="2">2</button>
            <button class="chip preset" data-runs="3">3</button>
            <button class="chip chip-four preset" data-runs="4">4<span class="chip-sub">FOUR</span></button>
            <button class="chip chip-six preset" data-runs="6">6<span class="chip-sub">SIX</span></button>
            <button class="chip chip-wicket" data-action="wicket">W<span class="chip-sub">WICKET</span></button>
            <button class="chip chip-wide" data-action="wide">Wd<span class="chip-sub">WIDE</span></button>
            <button class="chip chip-noball" data-action="noball">NB<span class="chip-sub">NO BALL</span></button>
          </div>

          <div class="flex-center gap-2 mt-3">
            <button id="undoBtn" class="btn btn-ghost btn-sm">↩ Undo</button>
            <button id="syncBtn" class="btn btn-ghost btn-sm">⟳ Sync offline</button>
            ${pending ? `<span class="badge badge-live">${pending} queued</span>` : ''}
          </div>

          <details style="margin-top:var(--sp-3)">
            <summary class="btn btn-ghost btn-sm" style="cursor:pointer;display:inline-flex">Advanced</summary>
            <div class="form-grid mt-3">
              <div class="form-group">
                <label class="form-label">Next batsman</label>
                <select class="form-control" id="nextStrikerId">
                  <option value="">Auto</option>
                  ${batting.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Dismissal text</label>
                <input class="form-control" id="dismissalText" placeholder="c Sharma b Bumrah" />
              </div>
              <div class="form-group">
                <label class="form-label">Runs off bat</label>
                <input class="form-control" id="manualRuns" type="number" min="0" max="6" value="0" />
              </div>
              <div class="form-group">
                <label class="form-label">Extra type</label>
                <select class="form-control" id="extraType">
                  <option value="">None</option>
                  <option value="wide">Wide</option>
                  <option value="no-ball">No-ball</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Extra runs</label>
                <input class="form-control" id="extraRuns" type="number" min="0" max="5" value="0" />
              </div>
              <div class="form-group" style="align-self:end">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
                  <input type="checkbox" id="isWicket" /> <span class="form-label" style="margin:0">Wicket</span>
                </label>
              </div>
            </div>
            <button class="btn btn-primary btn-sm" id="manualSubmit">Record Ball</button>
          </details>
        </div>

        <!-- Keyboard shortcuts -->
        <div class="card mb-4">
          <div class="card-title">Keyboard Shortcuts</div>
          <div class="shortcut-grid">
            <div class="shortcut-row"><kbd class="kbd">0-6</kbd><span class="shortcut-desc">Record runs</span></div>
            <div class="shortcut-row"><kbd class="kbd">W</kbd><span class="shortcut-desc">Wicket</span></div>
            <div class="shortcut-row"><kbd class="kbd">D</kbd><span class="shortcut-desc">Wide</span></div>
            <div class="shortcut-row"><kbd class="kbd">N</kbd><span class="shortcut-desc">No-ball</span></div>
          </div>
        </div>` : ''}

        <!-- Setup lineup if needed -->
        ${canScore && !isCompleted && !match.current_batsman_id ? `
        <div class="card mb-4">
          <div class="card-title">Set Opening Lineup</div>
          <div id="lineupErr" class="error-box" style="display:none"></div>
          <form id="lineupForm">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Striker (opening bat)</label>
                <select class="form-control" name="strikerId" required>
                  <option value="">Select player</option>
                  ${batting.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Non-striker</label>
                <select class="form-control" name="nonStrikerId" required>
                  <option value="">Select player</option>
                  ${batting.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Opening bowler</label>
                <select class="form-control" name="bowlerId" required>
                  <option value="">Select player</option>
                  ${bowling.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-footer">
              <button class="btn btn-primary" type="submit">Set Lineup & Start</button>
            </div>
          </form>
        </div>` : ''}

        <!-- Commentary feed -->
        ${recentBalls.length ? `
        <div class="card mb-4">
          <div class="card-title">Commentary</div>
          <div class="commentary-feed">
            ${recentBalls.map((b) => {
              const cls = commentaryClass(b);
              const label = ballDotLabel(b);
              const ballClass = b.is_wicket ? 'wicket' : b.runs_off_bat === 6 ? 'six' : b.runs_off_bat === 4 ? 'four' : b.extra_type === 'wide' ? 'wide' : b.extra_type === 'no-ball' ? 'noball' : '';
              const commentary = b.commentary ||
                (b.is_wicket ? `WICKET! ${esc(b.striker_name)} is OUT!` :
                 b.runs_off_bat === 6 ? `SIX! Great shot by ${esc(b.striker_name)}!` :
                 b.runs_off_bat === 4 ? `FOUR! Beautiful boundary!` :
                 b.extra_type ? `${b.extra_type === 'wide' ? 'Wide' : 'No-ball'} - extra run added.` :
                 b.runs_off_bat > 0 ? `${b.runs_off_bat} run${b.runs_off_bat > 1 ? 's' : ''} taken.` : `Dot ball.`);
              return `
                <div class="commentary-item ${cls}">
                  <div class="comm-ball ${ballClass}">${esc(label)}</div>
                  <div class="comm-text">${commentary}</div>
                </div>`;
            }).join('')}
          </div>
        </div>` : ''}

        <!-- Scorecard link -->
        <div class="card">
          <div class="flex-between">
            <span class="card-title">Full Scorecard</span>
            <button class="btn btn-secondary btn-sm" id="loadScorecardBtn">Load Scorecard</button>
          </div>
          <div id="scorecardContainer"></div>
        </div>
      </div>`;

    // Scoring handlers
    if (canScore && !isCompleted) {
      const scoringErr = document.getElementById('scoringErr');

      function payload(base = {}) {
        return {
          bowlerId: Number(document.getElementById('bowlerId')?.value || match.current_bowler_id || 0) || null,
          nextStrikerId: Number(document.getElementById('nextStrikerId')?.value || 0) || null,
          dismissalText: document.getElementById('dismissalText')?.value || '',
          ...base,
        };
      }

      async function submitBall(p, msg) {
        scoringErr.style.display = 'none';
        const btn = app.querySelector('[data-action="' + (p._action || '') + '"]');
        try {
          const result = await api(`/api/matches/${matchId}/balls`, {
            method: 'POST',
            body: JSON.stringify({ ...p, clientEventId: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }),
          });
          // Show milestone toast
          if (result.body?.milestones?.length) {
            result.body.milestones.forEach((m) => toast(m.message, 'milestone', 4000));
          } else {
            toast(msg || 'Ball recorded');
          }
          renderMatchDetail(matchId);
        } catch (err) {
          const count = queueEvent(matchId, p);
          scoringErr.textContent = `${err.message} — saved offline (${count} queued).`;
          scoringErr.style.display = 'block';
        }
      }

      app.querySelectorAll('.preset').forEach((btn) => {
        btn.onclick = () => submitBall(payload({ runs: Number(btn.dataset.runs), extraType: null, extraRuns: 0, isWicket: false }), `+${btn.dataset.runs}`);
      });
      app.querySelector('[data-action="wicket"]').onclick = () => submitBall(payload({ runs: 0, isWicket: true, _action: 'wicket' }), 'Wicket!');
      app.querySelector('[data-action="wide"]').onclick = () => submitBall(payload({ runs: 0, extraType: 'wide', extraRuns: 1, isWicket: false, _action: 'wide' }), 'Wide');
      app.querySelector('[data-action="noball"]').onclick = () => submitBall(payload({ runs: 0, extraType: 'no-ball', extraRuns: 1, isWicket: false, _action: 'noball' }), 'No-ball');

      document.getElementById('manualSubmit').onclick = () => submitBall(payload({
        runs: Number(document.getElementById('manualRuns').value || 0),
        extraType: document.getElementById('extraType').value || null,
        extraRuns: Number(document.getElementById('extraRuns').value || 0),
        isWicket: document.getElementById('isWicket').checked,
      }), 'Ball recorded');

      document.getElementById('undoBtn').onclick = async () => {
        try {
          await api(`/api/matches/${matchId}/balls/undo`, { method: 'POST' });
          toast('Last ball undone');
          renderMatchDetail(matchId);
        } catch (err) { toast(err.message, 'error'); }
      };

      document.getElementById('syncBtn').onclick = async () => {
        try {
          const result = await syncMatchOutbox(matchId);
          toast(`Synced ${result.synced}, failed ${result.failed}`);
          if (result.synced) renderMatchDetail(matchId);
        } catch (err) { toast(err.message, 'error'); }
      };

      const keyMap = { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '6': 6 };
      document.onkeydown = (e) => {
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (keyMap[e.key] !== undefined) return submitBall(payload({ runs: keyMap[e.key], extraType: null, extraRuns: 0, isWicket: false }), `+${e.key}`);
        if (e.key === 'w' || e.key === 'W') return submitBall(payload({ runs: 0, isWicket: true }), 'Wicket!');
        if (e.key === 'n' || e.key === 'N') return submitBall(payload({ runs: 0, extraType: 'no-ball', extraRuns: 1, isWicket: false }), 'No-ball');
        if (e.key === 'd' || e.key === 'D') return submitBall(payload({ runs: 0, extraType: 'wide', extraRuns: 1, isWicket: false }), 'Wide');
      };

      // Lineup form
      const lineupForm = document.getElementById('lineupForm');
      if (lineupForm) {
        const lineupErr = document.getElementById('lineupErr');
        lineupForm.onsubmit = async (e) => {
          e.preventDefault();
          lineupErr.style.display = 'none';
          const fd = new FormData(e.target);
          const sid = Number(fd.get('strikerId'));
          const nsid = Number(fd.get('nonStrikerId'));
          const bid = Number(fd.get('bowlerId'));
          if (sid === nsid) { lineupErr.textContent = 'Striker and non-striker must be different players'; lineupErr.style.display = 'block'; return; }
          try {
            await api(`/api/matches/${matchId}`, { method: 'PATCH', body: JSON.stringify({ strikerId: sid, nonStrikerId: nsid, bowlerId: bid }) });
            toast('Lineup set — start scoring!');
            renderMatchDetail(matchId);
          } catch (err) { lineupErr.textContent = err.message; lineupErr.style.display = 'block'; }
        };
      }

      // Auto-sync pending events
      if (pending) {
        syncMatchOutbox(matchId).then((r) => { if (r.synced) toast(`Auto-synced ${r.synced}`); }).catch(() => {});
      }
    }

    // Scorecard loader
    document.getElementById('loadScorecardBtn')?.addEventListener('click', async () => {
      const container = document.getElementById('scorecardContainer');
      container.innerHTML = `<div class="skeleton-wrap mt-3">${skeletonList(2, 50)}</div>`;
      try {
        const sc = await api(`/api/matches/${matchId}/scorecard`);
        container.innerHTML = buildScorecardHTML(sc);
      } catch (err) { container.innerHTML = `<div class="error-box mt-3">${esc(err.message)}</div>`; }
    });

  } catch (err) {
    app.innerHTML = `<div class="page"><div class="error-box">${esc(err.message)}</div></div>`;
  }
}

function buildScorecardHTML(sc) {
  const { batting = [], bowling = [], fallOfWickets = [], extras, total } = sc;
  return `
    <div class="mt-3">
      <div class="card-title mt-3">Batting</div>
      <table class="scorecard-table">
        <thead><tr><th>Batter</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th><th>Status</th></tr></thead>
        <tbody>
          ${batting.map((b) => `
            <tr>
              <td>${esc(b.name)}</td>
              <td class="num ${b.runs >= 50 ? 'hl' : ''}">${b.runs}</td>
              <td class="num">${b.balls}</td>
              <td class="num">${b.fours}</td>
              <td class="num">${b.sixes}</td>
              <td class="num">${b.strikeRate}</td>
              <td class="text-muted text-xs">${b.dismissal ? esc(b.dismissal) : '<span class="text-brand">not out</span>'}</td>
            </tr>`).join('')}
          <tr><td colspan="7" style="padding-top:8px"><strong>Extras:</strong> ${extras?.total ?? 0} (W: ${extras?.wides ?? 0}, NB: ${extras?.noBalls ?? 0})</td></tr>
          <tr><td colspan="7"><strong>Total: ${total?.runs ?? 0}/${total?.wickets ?? 0} (${total?.overs ?? '0.0'})</strong></td></tr>
        </tbody>
      </table>

      <div class="card-title mt-4">Bowling</div>
      <table class="scorecard-table">
        <thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Eco</th><th class="num">Wd</th><th class="num">NB</th></tr></thead>
        <tbody>
          ${bowling.map((b) => `
            <tr>
              <td>${esc(b.name)}</td>
              <td class="num">${b.overs}</td>
              <td class="num">${b.runsConceded}</td>
              <td class="num ${b.wickets >= 3 ? 'hl' : ''}">${b.wickets}</td>
              <td class="num">${b.economy}</td>
              <td class="num">${b.wides}</td>
              <td class="num">${b.noBalls}</td>
            </tr>`).join('')}
        </tbody>
      </table>

      ${fallOfWickets.length ? `
      <div class="card-title mt-4">Fall of Wickets</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px">
        ${fallOfWickets.map((f) => `<span class="badge badge-done text-sm">${f.wicket}/${f.runs} (${esc(f.batter)}, ${f.over})</span>`).join('')}
      </div>` : ''}
    </div>`;
}

// ─── Analytics ─────────────────────────────────────────────────────────────────
async function renderAnalytics() {
  app.innerHTML = `<div class="page"><div class="skeleton-wrap">${skeletonList(3, 60)}</div></div>`;
  try {
    const [data, lb] = await Promise.all([api('/api/analytics'), api('/api/leaderboard')]);

    const avgRR = data.widgets?.runRateByMatch?.filter((x) => x.run_rate)
      .reduce((a, b) => a + Number(b.run_rate), 0) /
      Math.max((data.widgets?.runRateByMatch || []).filter((x) => x.run_rate).length, 1) || 0;

    const maxRuns = Math.max(...(data.playerBatting || []).map((p) => p.runs), 1);

    app.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div>
            <h1 class="page-title">Analytics</h1>
            <p class="page-subtitle">Performance insights across all matches.</p>
          </div>
        </div>

        <!-- Stat cards -->
        <div class="grid grid-4 mb-6">
          <div class="stat-card" style="--stat-color:var(--brand)">
            <div class="stat-value">${data.teamTotals.reduce((s, t) => s + Number(t.total_matches || 0), 0)}</div>
            <div class="stat-label">Total Matches</div>
          </div>
          <div class="stat-card" style="--stat-color:var(--coral)">
            <div class="stat-value">${data.playerBatting.reduce((s, p) => s + Number(p.runs || 0), 0)}</div>
            <div class="stat-label">Total Runs</div>
          </div>
          <div class="stat-card" style="--stat-color:var(--gold)">
            <div class="stat-value">${avgRR.toFixed(2)}</div>
            <div class="stat-label">Avg Run Rate</div>
          </div>
          <div class="stat-card" style="--stat-color:var(--violet)">
            <div class="stat-value">${data.teamTotals.length}</div>
            <div class="stat-label">Active Teams</div>
          </div>
        </div>

        <div class="grid grid-2 mb-6">
          <!-- Top Scorers -->
          <div class="card">
            <div class="card-title">Top Run Scorers</div>
            ${lb.topScorers.length ? lb.topScorers.slice(0, 6).map((p, i) => `
              <div class="leaderboard-row">
                <div class="rank ${i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : ''}">${i + 1}</div>
                <div class="flex-center gap-2" style="flex:1">
                  <div class="avatar" style="width:28px;height:28px;font-size:10px">${initials(p.name)}</div>
                  <div><div class="lb-name">${esc(p.name)}</div><div class="lb-team">${esc(p.team || '')}</div></div>
                </div>
                <div class="text-right"><div class="lb-stat">${p.runs}</div><div class="lb-sub">${p.matches} matches</div></div>
              </div>`).join('') : '<p class="text-muted text-sm">No data yet.</p>'}
          </div>

          <!-- Top Wicket Takers -->
          <div class="card">
            <div class="card-title">Top Wicket Takers</div>
            ${lb.topWicketTakers.length ? lb.topWicketTakers.slice(0, 6).map((p, i) => `
              <div class="leaderboard-row">
                <div class="rank ${i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : ''}">${i + 1}</div>
                <div class="flex-center gap-2" style="flex:1">
                  <div class="avatar" style="width:28px;height:28px;font-size:10px">${initials(p.name)}</div>
                  <div><div class="lb-name">${esc(p.name)}</div><div class="lb-team">${esc(p.team || '')}</div></div>
                </div>
                <div class="text-right"><div class="lb-stat" style="color:var(--coral)">${p.wickets}</div><div class="lb-sub">eco ${p.economy}</div></div>
              </div>`).join('') : '<p class="text-muted text-sm">No data yet.</p>'}
          </div>
        </div>

        <!-- Batting stats bar chart -->
        ${data.playerBatting.length ? `
        <div class="card mb-6">
          <div class="card-title">Batting — Runs Tally</div>
          <div class="bar-chart">
            ${data.playerBatting.slice(0, 8).map((p) => `
              <div class="bar-row">
                <div class="bar-label">${esc(p.name)}</div>
                <div class="bar-track"><div class="bar-fill" style="--val:${Math.round((p.runs / maxRuns) * 100)}"></div></div>
                <div class="bar-value">${p.runs}</div>
              </div>
            `).join('')}
          </div>
        </div>` : ''}

        <!-- Recent matches -->
        ${data.recentMatches.length ? `
        <div class="card">
          <div class="card-title">Recent Matches</div>
          <table class="scorecard-table">
            <thead><tr><th>Match</th><th>Type</th><th class="num">Score</th><th class="num">Overs</th><th>Status</th></tr></thead>
            <tbody>
              ${data.recentMatches.map((m) => `
                <tr style="cursor:pointer" onclick="window.location.hash='#/matches/${m.id}'">
                  <td>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</td>
                  <td><span class="badge ${matchTypeBadge(m.match_type)}">${esc(m.match_type || 'T20')}</span></td>
                  <td class="num">${m.total_runs}/${m.wickets}</td>
                  <td class="num">${m.overs}</td>
                  <td><span class="badge ${m.status === 'LIVE' ? 'badge-live' : 'badge-done'}">${m.status}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : ''}
      </div>`;
  } catch (err) {
    app.innerHTML = `<div class="page"><div class="error-box">${esc(err.message)}</div></div>`;
  }
}

// ─── Init ──────────────────────────────────────────────────────────────────────
document.getElementById('settingsBtn')?.addEventListener('click', openSettings);
document.getElementById('closeSettingsBtn')?.addEventListener('click', closeSettings);
document.getElementById('settingsOverlay')?.addEventListener('click', closeSettings);

document.getElementById('saveAuthBtn')?.addEventListener('click', async () => {
  const drawer = document.getElementById('settingsDrawer');
  setAuth({
    role: drawer.querySelector('#drRoleSelect').value,
    actor: drawer.querySelector('#drActorInput').value.trim(),
    apiKey: drawer.querySelector('#drKeyInput').value.trim(),
  });
  await loadSession();
  toast('Auth profile saved');
  closeSettings();
  route();
});

window.addEventListener('hashchange', route);
loadSession().then(route);
