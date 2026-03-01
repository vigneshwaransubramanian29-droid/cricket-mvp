const app = document.getElementById('app');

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

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function setError(msg) {
  const e = document.getElementById('errorBox');
  if (e) e.textContent = msg || '';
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
  app.innerHTML = '<section class="card"><h2>Loading matches...</h2></section>';
  try {
    const matches = await api('/api/matches');
    app.innerHTML = `
      <section class="card">
        <h2>Live & Recent Matches</h2>
        <p class="muted">Tap a match to continue scoring on a single screen.</p>
      </section>
      <section class="grid">
        ${matches
          .map(
            (m) => `
            <article class="card compact">
              <div class="row"><strong>#${m.id}</strong><span class="badge">${esc(m.status)}</span></div>
              <h3>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</h3>
              <p class="score">${m.score.total}/${m.score.wickets} <span>${m.score.overs} ov</span></p>
              <a class="card-action" href="#/matches/${m.id}">Open</a>
            </article>
          `
          )
          .join('') || '<article class="card"><p>No matches yet.</p></article>'}
      </section>
    `;
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function renderTeams() {
  app.innerHTML = '<section class="card"><h2>Loading teams...</h2></section>';
  try {
    const [teams, players] = await Promise.all([api('/api/teams'), api('/api/players/master')]);

    app.innerHTML = `
      <section class="card">
        <h2>Team & Player Management</h2>
        <div id="errorBox" class="error"></div>
        <div class="split">
          <form id="teamForm">
            <h3>Create Team</h3>
            <input name="name" placeholder="Team name" required />
            <button type="submit">Create Team</button>
          </form>

          <form id="playerMasterForm">
            <h3>Create Player Profile</h3>
            <input name="name" placeholder="Player name" required />
            <input name="role" placeholder="Role (e.g. Batter / All-rounder)" required />
            <input name="battingStyle" placeholder="Batting style" required />
            <input name="bowlingStyle" placeholder="Bowling style" required />
            <input name="contact" placeholder="Contact or handle (optional)" />
            <textarea name="notes" rows="2" placeholder="Notes (optional)"></textarea>
            <button type="submit">Create Player Master</button>
          </form>
        </div>
      </section>

      <section class="card">
        <h3>Master Players</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Role</th><th>Batting</th><th>Bowling</th><th>Contact</th></tr></thead>
            <tbody>
            ${players
              .map(
                (p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.role || '-')}</td><td>${esc(
                  p.batting_style || '-'
                )}</td><td>${esc(p.bowling_style || '-')}</td><td>${esc(p.contact || '-')}</td></tr>`
              )
              .join('') || '<tr><td colspan="5">No players yet</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>

      <section class="grid">
        ${teams
          .map(
            (t) => `
              <article class="card compact">
                <h3>${esc(t.name)}</h3>
                <form class="assignForm" data-team="${t.id}">
                  <select name="playerId" required>
                    <option value="">Assign from master list</option>
                    ${players.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                  </select>
                  <button type="submit">Assign</button>
                </form>
                <div id="roster-${t.id}" class="muted">Loading roster...</div>
              </article>
            `
          )
          .join('')}
      </section>
    `;

    document.getElementById('teamForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      try {
        await api('/api/teams', { method: 'POST', body: JSON.stringify({ name: e.target.name.value.trim() }) });
        route();
      } catch (err) {
        setError(err.message);
      }
    };

    document.getElementById('playerMasterForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      const body = {
        name: e.target.name.value,
        role: e.target.role.value,
        battingStyle: e.target.battingStyle.value,
        bowlingStyle: e.target.bowlingStyle.value,
        contact: e.target.contact.value,
        notes: e.target.notes.value,
      };
      if (!body.name.trim() || !body.role.trim() || !body.battingStyle.trim() || !body.bowlingStyle.trim()) {
        return setError('Name, role, batting style, and bowling style are required');
      }
      try {
        await api('/api/players/master', { method: 'POST', body: JSON.stringify(body) });
        route();
      } catch (err) {
        setError(err.message);
      }
    };

    for (const t of teams) loadRoster(t.id);

    document.querySelectorAll('.assignForm').forEach((f) => {
      f.onsubmit = async (e) => {
        e.preventDefault();
        setError('');
        const teamId = Number(f.dataset.team);
        const playerId = Number(f.playerId.value);
        try {
          await api(`/api/teams/${teamId}/players`, { method: 'POST', body: JSON.stringify({ playerId }) });
          toast('Assigned');
          loadRoster(teamId);
        } catch (err) {
          setError(err.message);
        }
      };
    });
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function loadRoster(teamId) {
  const box = document.getElementById(`roster-${teamId}`);
  if (!box) return;
  try {
    const roster = await api(`/api/players?teamId=${teamId}`);
    box.innerHTML = roster.length
      ? `<ul class="list">${roster
          .map(
            (p) => `<li>${esc(p.name)} <small>${esc(p.role || 'Player')}</small> <button class="mini" data-team="${teamId}" data-player="${p.id}">Unassign</button></li>`
          )
          .join('')}</ul>`
      : '<p>No players assigned.</p>';

    box.querySelectorAll('button.mini').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api(`/api/teams/${btn.dataset.team}/players/${btn.dataset.player}`, { method: 'DELETE' });
          toast('Unassigned (profile kept)');
          loadRoster(teamId);
        } catch (err) {
          setError(err.message);
        }
      };
    });
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
}

async function renderMatches() {
  app.innerHTML = '<section class="card"><h2>Loading...</h2></section>';
  try {
    const [teams, matches] = await Promise.all([api('/api/teams'), api('/api/matches')]);
    app.innerHTML = `
      <section class="card">
        <h2>Create Match</h2>
        <div id="errorBox" class="error"></div>
        <form id="matchForm">
          <select name="teamAId" required><option value="">Team A</option>${teams
            .map((t) => `<option value="${t.id}">${esc(t.name)}</option>`)
            .join('')}</select>
          <select name="teamBId" required><option value="">Team B</option>${teams
            .map((t) => `<option value="${t.id}">${esc(t.name)}</option>`)
            .join('')}</select>
          <input type="number" name="oversLimit" min="1" max="50" value="20" required />
          <button>Create Match</button>
        </form>
      </section>

      <section class="grid">
        ${matches
          .map(
            (m) => `<article class="card compact"><h3>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</h3><p class="score">${m.score.total}/${m.score.wickets} <span>${m.score.overs}</span></p><a class="card-action" href="#/matches/${m.id}">Score</a></article>`
          )
          .join('')}
      </section>
    `;

    document.getElementById('matchForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      try {
        const body = {
          teamAId: Number(e.target.teamAId.value),
          teamBId: Number(e.target.teamBId.value),
          oversLimit: Number(e.target.oversLimit.value),
        };
        const m = await api('/api/matches', { method: 'POST', body: JSON.stringify(body) });
        window.location.hash = `#/matches/${m.id}`;
      } catch (err) {
        setError(err.message);
      }
    };
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function renderMatchDetail(matchId) {
  app.innerHTML = '<section class="card"><h2>Loading scorer...</h2></section>';
  try {
    const data = await api(`/api/matches/${matchId}`);
    const batting = data.teams.battingPlayers;
    const bowling = data.teams.bowlingPlayers;

    const shotPresets = [
      { label: '🛡️ Dot', runs: 0, text: 'Defensive dot' },
      { label: '1️⃣ Single', runs: 1, text: 'Single' },
      { label: '2️⃣ Two', runs: 2, text: 'Two runs' },
      { label: '4️⃣ Four', runs: 4, text: 'Boundary 4' },
      { label: '6️⃣ Six', runs: 6, text: 'Six' },
    ];

    app.innerHTML = `
      <section class="card sticky-score">
        <div class="row wrap"><h2>${esc(data.match.team_a_name)} vs ${esc(data.match.team_b_name)}</h2><a class="card-action" href="#/matches">Back</a></div>
        <p class="score big">${data.score.total}/${data.score.wickets} <span>${data.score.overs} / ${data.match.overs_limit} ov</span></p>
        <p class="muted">Striker: ${esc(data.currentBatsmen.striker?.name || 'Not set')} · Bowler: ${esc(
      bowling.find((b) => b.id === data.match.current_bowler_id)?.name || 'Not set'
    )}</p>
        <div id="errorBox" class="error"></div>
      </section>

      <section class="card">
        <h3>Ultra-Quick Scoring Bar</h3>
        <div class="quickbar">
          ${shotPresets.map((s) => `<button class="chip preset" data-runs="${s.runs}" data-msg="${esc(s.text)}">${s.label}</button>`).join('')}
          <button class="chip wicket" data-action="wicket">❌ Wicket</button>
          <button class="chip extra" data-action="wide">⬅️ Wide</button>
          <button class="chip extra" data-action="noball">⚪ No-ball</button>
        </div>

        <details id="advDrawer">
          <summary>Advanced / less-common details</summary>
          <div class="grid two">
            <label>Bowler
              <select id="bowlerId"><option value="">Keep current</option>${bowling
                .map((p) => `<option value="${p.id}" ${p.id === data.match.current_bowler_id ? 'selected' : ''}>${esc(p.name)}</option>`)
                .join('')}</select>
            </label>
            <label>Next batsman (for wicket)
              <select id="nextStrikerId"><option value="">Auto/none</option>${batting
                .map((p) => `<option value="${p.id}">${esc(p.name)}</option>`)
                .join('')}</select>
            </label>
            <label>Runs off bat
              <input id="manualRuns" type="number" min="0" max="6" value="0" />
            </label>
            <label>Extra type
              <select id="extraType"><option value="">None</option><option value="wide">Wide</option><option value="no-ball">No-ball</option></select>
            </label>
            <label>Extra runs
              <input id="extraRuns" type="number" min="0" max="5" value="0" />
            </label>
            <label>Dismissal text
              <input id="dismissalText" placeholder="c & b, run out, lbw..." />
            </label>
          </div>
          <label class="inline"><input id="isWicket" type="checkbox" /> Wicket on this ball</label>
          <button id="manualSubmit">Record Advanced Ball</button>
        </details>

        <div class="row wrap" style="margin-top:10px;">
          <button id="undoBtn" class="btn-subtle">↩ Undo last ball</button>
          <small class="muted">Instant feedback + one-tap rollback</small>
        </div>
      </section>

      <section class="card">
        <h3>Recent Balls</h3>
        <div class="feed">
          ${data.recentBalls
            .map(
              (b) => `<div class="feed-item"><strong>#${b.ball_number}</strong> ${esc(b.striker_name || '-')} vs ${esc(
                b.bowler_name || '-'
              )} · ${b.runs_off_bat}${b.extra_type ? ` +${b.extra_runs} ${esc(b.extra_type)}` : ''}${
                b.is_wicket ? ' · W' : ''
              }</div>`
            )
            .join('') || '<p>No deliveries yet</p>'}
        </div>
      </section>
    `;

    const defaults = {
      bowlerId: Number(data.match.current_bowler_id || 0) || null,
      dismissalText: '',
      nextStrikerId: null,
    };

    function getPayload(base = {}) {
      const bowlerId = Number(document.getElementById('bowlerId')?.value || defaults.bowlerId || 0) || null;
      const nextStrikerId = Number(document.getElementById('nextStrikerId')?.value || 0) || null;
      const dismissalText = document.getElementById('dismissalText')?.value || defaults.dismissalText;
      return { bowlerId, nextStrikerId, dismissalText, ...base };
    }

    async function submitBall(payload, successText = 'Ball recorded') {
      setError('');
      try {
        await api(`/api/matches/${matchId}/balls`, { method: 'POST', body: JSON.stringify(payload) });
        toast(successText);
        renderMatchDetail(matchId);
      } catch (err) {
        setError(err.message);
      }
    }

    document.querySelectorAll('.preset').forEach((btn) => {
      btn.onclick = () => submitBall(getPayload({ runs: Number(btn.dataset.runs), extraType: null, extraRuns: 0, isWicket: false }), btn.dataset.msg);
    });

    document.querySelector('[data-action="wicket"]').onclick = () =>
      submitBall(getPayload({ runs: 0, extraType: null, extraRuns: 0, isWicket: true }), 'Wicket recorded');

    document.querySelector('[data-action="wide"]').onclick = () =>
      submitBall(getPayload({ runs: 0, extraType: 'wide', extraRuns: 1, isWicket: false }), 'Wide');

    document.querySelector('[data-action="noball"]').onclick = () =>
      submitBall(getPayload({ runs: 0, extraType: 'no-ball', extraRuns: 1, isWicket: false }), 'No-ball');

    document.getElementById('manualSubmit').onclick = () => {
      const payload = getPayload({
        runs: Number(document.getElementById('manualRuns').value || 0),
        extraType: document.getElementById('extraType').value || null,
        extraRuns: Number(document.getElementById('extraRuns').value || 0),
        isWicket: document.getElementById('isWicket').checked,
      });
      submitBall(payload, 'Advanced ball recorded');
    };

    document.getElementById('undoBtn').onclick = async () => {
      setError('');
      try {
        await api(`/api/matches/${matchId}/balls/undo`, { method: 'POST' });
        toast('Last ball undone');
        renderMatchDetail(matchId);
      } catch (err) {
        setError(err.message);
      }
    };
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

async function renderAnalytics() {
  app.innerHTML = '<section class="card"><h2>Loading analytics...</h2></section>';
  try {
    const data = await api('/api/analytics');

    app.innerHTML = `
      <section class="card">
        <h2>Analytics</h2>
        <p class="muted">Lightweight metrics from recorded matches and ball events.</p>
      </section>

      <section class="card">
        <h3>Team-wise Total Matches</h3>
        <div class="table-wrap"><table><thead><tr><th>Team</th><th>Matches</th></tr></thead><tbody>
        ${data.teamTotals.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.total_matches}</td></tr>`).join('')}
        </tbody></table></div>
      </section>

      <section class="card">
        <h3>Player Batting (Runs / Balls / SR)</h3>
        <div class="table-wrap"><table><thead><tr><th>Player</th><th>Runs</th><th>Balls</th><th>Strike Rate</th></tr></thead><tbody>
        ${data.playerBatting
          .map((p) => `<tr><td>${esc(p.name)}</td><td>${p.runs}</td><td>${p.balls}</td><td>${p.strikeRate ?? '-'}</td></tr>`)
          .join('') || '<tr><td colspan="4">No batting events yet</td></tr>'}
        </tbody></table></div>
      </section>

      <section class="card">
        <h3>Recent Match Summaries</h3>
        <ul class="list">${data.recentMatches.map((m) => `<li>${esc(m.summary)} <small>(${esc(m.status)})</small></li>`).join('')}</ul>
      </section>
    `;
  } catch (err) {
    app.innerHTML = `<section class="card"><p class="error">${esc(err.message)}</p></section>`;
  }
}

window.addEventListener('hashchange', route);
route();
