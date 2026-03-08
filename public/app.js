const app = document.getElementById('app');
const OUTBOX_KEY = 'cmvp_offline_outbox_v1';
const AUTH_KEY = 'cmvp_auth_v1';
let session = null;

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 1400);
}

function getAuth() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || '{}'); } catch { return {}; }
}

function setAuth(next) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(next));
}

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
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function setError(msg) {
  const e = document.getElementById('errorBox');
  if (e) e.textContent = msg || '';
}

function getOutbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch { return []; }
}

function setOutbox(items) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
}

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

async function loadSession() {
  try {
    session = await api('/api/session');
  } catch {
    session = null;
  }
}

function route() {
  const hash = window.location.hash || '#/';
  const parts = hash.slice(2).split('/');
  if (parts[0] === 'teams') return renderTeams();
  if (parts[0] === 'analytics') return renderAnalytics();
  if (parts[0] === 'matches' && parts[1]) return renderMatchDetail(parts[1]);
  if (parts[0] === 'matches') return renderMatches();
  return renderHome();
}

async function renderHome() {
  app.innerHTML = '<section class="card"><h2>Loading...</h2></section>';
  try {
    const matches = await api('/api/matches');
    const auth = getAuth();
    app.innerHTML = `
      <section class="card">
        <h2>Live & Recent Matches</h2>
        <p class="muted">Fast scoring + offline-safe draft sync.</p>
        <div class="split">
          <label>Role
            <select id="roleSelect">
              <option value="viewer" ${auth.role === 'viewer' ? 'selected' : ''}>viewer</option>
              <option value="scorer" ${auth.role === 'scorer' ? 'selected' : ''}>scorer</option>
              <option value="admin" ${auth.role === 'admin' ? 'selected' : ''}>admin</option>
            </select>
          </label>
          <label>Actor
            <input id="actorInput" value="${esc(auth.actor || 'mobile-scorer')}" />
          </label>
          <label>API key (optional)
            <input id="keyInput" value="${esc(auth.apiKey || '')}" />
          </label>
          <button id="saveAuthBtn">Save auth profile</button>
        </div>
        <small class="muted">Session: ${esc(session?.role || 'unknown')} (${(session?.permissions || []).join(', ')})</small>
      </section>
      <section class="grid">
        ${matches.map((m) => `
          <article class="card compact">
            <div class="row"><strong>#${m.id}</strong><span class="badge">${esc(m.status)}</span></div>
            <h3>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</h3>
            <p class="score">${m.score.total}/${m.score.wickets} <span>${m.score.overs} ov</span></p>
            <a class="card-action" href="#/matches/${m.id}">Open</a>
          </article>
        `).join('') || '<article class="card"><p>No matches yet.</p></article>'}
      </section>`;

    document.getElementById('saveAuthBtn').onclick = async () => {
      setAuth({
        role: document.getElementById('roleSelect').value,
        actor: document.getElementById('actorInput').value.trim(),
        apiKey: document.getElementById('keyInput').value.trim(),
      });
      await loadSession();
      toast('Auth profile updated');
      route();
    };
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function renderTeams() {
  if (!session?.permissions?.includes('manage')) {
    app.innerHTML = '<section class="card"><p class="error">Team management is admin-only.</p></section>';
    return;
  }
  app.innerHTML = '<section class="card"><h2>Loading teams...</h2></section>';
  try {
    const [teams, players] = await Promise.all([api('/api/teams'), api('/api/players/master')]);
    app.innerHTML = `<section class="card"><h2>Team & Player Management</h2><div id="errorBox" class="error"></div>
      <div class="split"><form id="teamForm"><h3>Create Team</h3><input name="name" required /><button>Create Team</button></form>
      <form id="playerMasterForm"><h3>Create Player Profile</h3><input name="name" required /><input name="role" required />
      <input name="battingStyle" required /><input name="bowlingStyle" required /><input name="contact" />
      <textarea name="notes" rows="2"></textarea><button>Create Player Master</button></form></div></section>
      <section class="grid">${teams.map((t)=>`<article class="card compact"><h3>${esc(t.name)}</h3><form class="assignForm" data-team="${t.id}"><select name="playerId" required><option value="">Assign</option>${players.map((p)=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select><button>Assign</button></form><div id="roster-${t.id}" class="muted">Loading...</div></article>`).join('')}</section>`;

    document.getElementById('teamForm').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/teams', { method:'POST', body: JSON.stringify({ name: e.target.name.value.trim() })}); route(); } catch (err) { setError(err.message);} };
    document.getElementById('playerMasterForm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/api/players/master', { method: 'POST', body: JSON.stringify({ name: e.target.name.value, role: e.target.role.value, battingStyle: e.target.battingStyle.value, bowlingStyle: e.target.bowlingStyle.value, contact: e.target.contact.value, notes: e.target.notes.value })}); route(); } catch (err) { setError(err.message); }
    };

    for (const t of teams) loadRoster(t.id);
    document.querySelectorAll('.assignForm').forEach((f)=>{ f.onsubmit = async (e)=>{ e.preventDefault(); try { await api(`/api/teams/${Number(f.dataset.team)}/players`, { method:'POST', body: JSON.stringify({ playerId: Number(f.playerId.value) })}); loadRoster(Number(f.dataset.team)); toast('Assigned'); } catch (err) { setError(err.message); } }; });
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function loadRoster(teamId) {
  const box = document.getElementById(`roster-${teamId}`);
  if (!box) return;
  try {
    const roster = await api(`/api/players?teamId=${teamId}`);
    box.innerHTML = roster.length ? `<ul class="list">${roster.map((p)=>`<li>${esc(p.name)} <button class="mini" data-team="${teamId}" data-player="${p.id}">Unassign</button></li>`).join('')}</ul>` : '<p>No players assigned.</p>';
    box.querySelectorAll('button.mini').forEach((btn)=>{ btn.onclick = async ()=>{ await api(`/api/teams/${btn.dataset.team}/players/${btn.dataset.player}`, { method:'DELETE'}); loadRoster(teamId); }; });
  } catch (err) { box.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
}

async function renderMatches() {
  app.innerHTML = '<section class="card"><h2>Loading...</h2></section>';
  try {
    const [teams, matches] = await Promise.all([api('/api/teams'), api('/api/matches')]);
    app.innerHTML = `<section class="card"><h2>Create Match</h2><div id="errorBox" class="error"></div><form id="matchForm"><select name="teamAId" required><option value="">Team A</option>${teams.map((t)=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select><select name="teamBId" required><option value="">Team B</option>${teams.map((t)=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select><input type="number" name="oversLimit" min="1" max="50" value="20" required /><button>Create Match</button></form></section>
    <section class="grid">${matches.map((m)=>`<article class="card compact"><h3>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</h3><p class="score">${m.score.total}/${m.score.wickets} <span>${m.score.overs}</span></p><a class="card-action" href="#/matches/${m.id}">Score</a></article>`).join('')}</section>`;
    document.getElementById('matchForm').onsubmit = async (e)=>{ e.preventDefault(); try { const m = await api('/api/matches', { method:'POST', body: JSON.stringify({ teamAId: Number(e.target.teamAId.value), teamBId: Number(e.target.teamBId.value), oversLimit: Number(e.target.oversLimit.value) })}); window.location.hash = `#/matches/${m.id}`; } catch (err) { setError(err.message); } };
  } catch (err) { app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`; }
}

async function renderMatchDetail(matchId) {
  app.innerHTML = '<section class="card"><h2>Loading scorer...</h2></section>';
  try {
    const data = await api(`/api/matches/${matchId}`);
    const batting = data.teams.battingPlayers;
    const bowling = data.teams.bowlingPlayers;
    const pending = getOutbox().filter((e) => Number(e.matchId) === Number(matchId)).length;

    app.innerHTML = `
      <section class="card sticky-score"><div class="row wrap"><h2>${esc(data.match.team_a_name)} vs ${esc(data.match.team_b_name)}</h2><a class="card-action" href="#/matches">Back</a></div>
      <p class="score big">${data.score.total}/${data.score.wickets} <span>${data.score.overs} / ${data.match.overs_limit} ov</span></p>
      <p class="muted">Striker: ${esc(data.currentBatsmen.striker?.name || 'Not set')} · Bowler: ${esc(bowling.find((b)=>b.id===data.match.current_bowler_id)?.name || 'Not set')}</p>
      <p class="muted">Offline queue: <strong>${pending}</strong> event(s)</p><div id="errorBox" class="error"></div></section>

      <section class="card"><h3>Pro QuickPad (tap or keyboard 0/1/2/3/4/6, W, N, D)</h3>
      <div class="quickbar">
      <button class="chip preset" data-runs="0">0</button><button class="chip preset" data-runs="1">1</button><button class="chip preset" data-runs="2">2</button>
      <button class="chip preset" data-runs="3">3</button><button class="chip preset" data-runs="4">4</button><button class="chip preset" data-runs="6">6</button>
      <button class="chip wicket" data-action="wicket">Wicket</button><button class="chip extra" data-action="wide">Wide</button><button class="chip extra" data-action="noball">No-ball</button>
      </div>
      <div class="row wrap" style="margin-top:10px;"><button id="undoBtn" class="btn-subtle">Undo</button><button id="syncBtn" class="btn-subtle">Sync queued</button></div>
      <details><summary>Advanced</summary><div class="grid two"><label>Bowler<select id="bowlerId"><option value="">Keep</option>${bowling.map((p)=>`<option value="${p.id}" ${p.id===data.match.current_bowler_id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label>Next batsman<select id="nextStrikerId"><option value="">Auto/none</option>${batting.map((p)=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <label>Runs<input id="manualRuns" type="number" min="0" max="6" value="0"/></label><label>Extra<select id="extraType"><option value="">None</option><option value="wide">Wide</option><option value="no-ball">No-ball</option></select></label>
      <label>Extra runs<input id="extraRuns" type="number" min="0" max="5" value="0"/></label><label>Dismissal<input id="dismissalText"/></label></div><label class="inline"><input id="isWicket" type="checkbox"/>Wicket</label><button id="manualSubmit">Record</button></details></section>`;

    function payload(base = {}) {
      return {
        bowlerId: Number(document.getElementById('bowlerId')?.value || data.match.current_bowler_id || 0) || null,
        nextStrikerId: Number(document.getElementById('nextStrikerId')?.value || 0) || null,
        dismissalText: document.getElementById('dismissalText')?.value || '',
        ...base,
      };
    }

    async function submitBall(p, msg) {
      try {
        await api(`/api/matches/${matchId}/balls`, { method: 'POST', body: JSON.stringify({ ...p, clientEventId: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }) });
        toast(msg || 'Ball recorded');
        renderMatchDetail(matchId);
      } catch (err) {
        const count = queueEvent(matchId, p);
        setError(`${err.message}. Saved offline (${count} queued).`);
      }
    }

    document.querySelectorAll('.preset').forEach((btn)=>{ btn.onclick = ()=>submitBall(payload({ runs: Number(btn.dataset.runs), extraType: null, extraRuns: 0, isWicket: false }), 'Ball'); });
    document.querySelector('[data-action="wicket"]').onclick = ()=>submitBall(payload({ runs: 0, extraType: null, extraRuns: 0, isWicket: true }), 'Wicket');
    document.querySelector('[data-action="wide"]').onclick = ()=>submitBall(payload({ runs: 0, extraType: 'wide', extraRuns: 1, isWicket: false }), 'Wide');
    document.querySelector('[data-action="noball"]').onclick = ()=>submitBall(payload({ runs: 0, extraType: 'no-ball', extraRuns: 1, isWicket: false }), 'No-ball');
    document.getElementById('manualSubmit').onclick = ()=>submitBall(payload({ runs: Number(document.getElementById('manualRuns').value || 0), extraType: document.getElementById('extraType').value || null, extraRuns: Number(document.getElementById('extraRuns').value || 0), isWicket: document.getElementById('isWicket').checked }), 'Advanced ball');
    document.getElementById('undoBtn').onclick = async ()=>{ try { await api(`/api/matches/${matchId}/balls/undo`, { method: 'POST' }); renderMatchDetail(matchId);} catch (err) { setError(err.message);} };
    document.getElementById('syncBtn').onclick = async ()=>{ try { const result = await syncMatchOutbox(matchId); toast(`Synced ${result.synced}, failed ${result.failed}`); renderMatchDetail(matchId);} catch (err) { setError(err.message);} };

    const keyMap = { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '6': 6 };
    document.onkeydown = (e) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      if (keyMap[e.key] !== undefined) return submitBall(payload({ runs: keyMap[e.key], extraType: null, extraRuns: 0, isWicket: false }), `+${e.key}`);
      if (e.key.toLowerCase() === 'w') return submitBall(payload({ runs: 0, isWicket: true }), 'Wicket');
      if (e.key.toLowerCase() === 'n') return submitBall(payload({ runs: 0, extraType: 'no-ball', extraRuns: 1, isWicket: false }), 'No-ball');
      if (e.key.toLowerCase() === 'd') return submitBall(payload({ runs: 0, extraType: 'wide', extraRuns: 1, isWicket: false }), 'Wide');
    };

    if (pending) {
      try {
        const result = await syncMatchOutbox(matchId);
        if (result.synced) toast(`Auto-synced ${result.synced}`);
      } catch {}
    }
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function renderAnalytics() {
  app.innerHTML = '<section class="card"><h2>Loading analytics...</h2></section>';
  try {
    const data = await api('/api/analytics');
    app.innerHTML = `<section class="card"><h2>Analytics</h2></section>
    <section class="grid"><article class="card compact"><h3>Avg Run Rate (last 8)</h3><p class="score">${(data.widgets?.runRateByMatch || []).filter((x)=>x.run_rate).reduce((a,b)=>a+Number(b.run_rate),0) / Math.max((data.widgets?.runRateByMatch || []).filter((x)=>x.run_rate).length,1) || 0}</p></article>
    <article class="card compact"><h3>Total Wickets (last 8)</h3><p class="score">${(data.widgets?.wicketsByMatch || []).reduce((a,b)=>a+Number(b.wickets||0),0)}</p></article></section>
    <section class="card"><h3>Team Matches</h3><div class="table-wrap"><table><thead><tr><th>Team</th><th>Matches</th></tr></thead><tbody>${data.teamTotals.map((t)=>`<tr><td>${esc(t.name)}</td><td>${t.total_matches}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="card"><h3>Batting</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Runs</th><th>Balls</th><th>SR</th></tr></thead><tbody>${data.playerBatting.map((p)=>`<tr><td>${esc(p.name)}</td><td>${p.runs}</td><td>${p.balls}</td><td>${p.strikeRate ?? '-'}</td></tr>`).join('') || '<tr><td colspan="4">No data</td></tr>'}</tbody></table></div></section>`;
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

window.addEventListener('hashchange', route);
loadSession().then(route);
