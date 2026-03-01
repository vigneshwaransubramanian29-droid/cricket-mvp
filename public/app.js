const app = document.getElementById('app');

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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
  if (parts[0] === 'matches' && parts[1]) return renderMatchDetail(parts[1]);
  if (parts[0] === 'matches') return renderMatches();
  return renderHome();
}

function renderHome() {
  app.innerHTML = `
    <div class="card">
      <h2>Welcome</h2>
      <p>Simple CricHeroes-like MVP. Use the links above to create teams, players and score live matches.</p>
      <ul>
        <li>Create teams + players</li>
        <li>Create match</li>
        <li>Ball-by-ball scoring (runs, wicket, wides/no-balls)</li>
        <li>Live scorecard + recent balls</li>
      </ul>
    </div>
  `;
}

async function renderTeams() {
  try {
    const teams = await api('/api/teams');
    app.innerHTML = `
      <div class="card">
        <h2>Teams</h2>
        <div id="errorBox" class="error"></div>
        <form id="teamForm">
          <input name="name" placeholder="Team name" required />
          <button type="submit">Create Team</button>
        </form>
      </div>

      <div class="grid">
        ${teams
          .map(
            (t) => `
          <div class="card">
            <h3>${esc(t.name)}</h3>
            <form class="playerForm" data-team="${t.id}">
              <input name="name" placeholder="Player name" required />
              <button type="submit">Add Player</button>
            </form>
            <div id="players-${t.id}" class="muted">Loading players...</div>
          </div>`
          )
          .join('')}
      </div>
    `;

    document.getElementById('teamForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      const name = e.target.name.value.trim();
      if (!name) return;
      try {
        await api('/api/teams', {
          method: 'POST',
          body: JSON.stringify({ name }),
        });
        route();
      } catch (err) {
        setError(err.message);
      }
    };

    for (const t of teams) {
      loadPlayers(t.id);
    }

    document.querySelectorAll('.playerForm').forEach((f) => {
      f.onsubmit = async (e) => {
        e.preventDefault();
        setError('');
        const teamId = Number(f.dataset.team);
        const name = f.name.value.trim();
        if (!name) return;
        try {
          await api('/api/players', {
            method: 'POST',
            body: JSON.stringify({ teamId, name }),
          });
          f.reset();
          loadPlayers(teamId);
        } catch (err) {
          setError(err.message);
        }
      };
    });
  } catch (err) {
    app.innerHTML = `<div class="card error">${esc(err.message)}</div>`;
  }
}

async function loadPlayers(teamId) {
  const box = document.getElementById(`players-${teamId}`);
  if (!box) return;
  try {
    const players = await api(`/api/players?teamId=${teamId}`);
    if (!players.length) {
      box.innerHTML = '<span class="muted">No players yet.</span>';
      return;
    }
    box.innerHTML = `<ul class="list">${players.map((p) => `<li>${esc(p.name)}</li>`).join('')}</ul>`;
  } catch (err) {
    box.textContent = err.message;
  }
}

async function renderMatches() {
  try {
    const [teams, matches] = await Promise.all([api('/api/teams'), api('/api/matches')]);

    app.innerHTML = `
      <div class="card">
        <h2>Matches</h2>
        <div id="errorBox" class="error"></div>
        <form id="matchForm">
          <label>Team A <select name="teamAId" required>
            <option value="">Select Team A</option>
            ${teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
          </select></label>
          <label>Team B <select name="teamBId" required>
            <option value="">Select Team B</option>
            ${teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
          </select></label>
          <label>Overs limit <input type="number" name="oversLimit" value="20" min="1" max="50" required /></label>
          <button type="submit">Create Match</button>
        </form>
      </div>

      <div class="grid">
        ${matches
          .map(
            (m) => `
          <div class="card">
            <h3>${esc(m.team_a_name)} vs ${esc(m.team_b_name)}</h3>
            <div class="score">${m.score.total}/${m.score.wickets} (${m.score.overs})</div>
            <p class="muted">Status: ${esc(m.status)} | Overs: ${m.overs_limit}</p>
            <a href="#/matches/${m.id}">Open Match #${m.id}</a>
          </div>`
          )
          .join('') || '<div class="card">No matches yet.</div>'}
      </div>
    `;

    document.getElementById('matchForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      const body = {
        teamAId: Number(e.target.teamAId.value),
        teamBId: Number(e.target.teamBId.value),
        oversLimit: Number(e.target.oversLimit.value),
      };

      try {
        const m = await api('/api/matches', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        window.location.hash = `#/matches/${m.id}`;
      } catch (err) {
        setError(err.message);
      }
    };
  } catch (err) {
    app.innerHTML = `<div class="card error">${esc(err.message)}</div>`;
  }
}

async function renderMatchDetail(matchId) {
  try {
    const data = await api(`/api/matches/${matchId}`);

    const teamAPlayers = await api(`/api/players?teamId=${data.match.team_a_id}`);
    const teamBPlayers = await api(`/api/players?teamId=${data.match.team_b_id}`);
    const allPlayers = [...teamAPlayers, ...teamBPlayers];

    app.innerHTML = `
      <div class="card">
        <h2>${esc(data.match.team_a_name)} vs ${esc(data.match.team_b_name)} (Match #${data.match.id})</h2>
        <div class="score">${data.score.total}/${data.score.wickets} (${data.score.overs})</div>
        <p class="muted">Overs limit: ${data.match.overs_limit} | Status: ${esc(data.match.status)}</p>

        <h3>Current Batsmen</h3>
        <p>${data.currentBatsmen.striker ? `${esc(data.currentBatsmen.striker.name)}: ${data.currentBatsmen.striker.runs} (${data.currentBatsmen.striker.balls})` : 'Striker not set'}</p>
        <p>${data.currentBatsmen.nonStriker ? `${esc(data.currentBatsmen.nonStriker.name)}: ${data.currentBatsmen.nonStriker.runs} (${data.currentBatsmen.nonStriker.balls})` : 'Non-striker not set'}</p>
      </div>

      <div class="card">
        <h3>Score This Ball</h3>
        <div id="errorBox" class="error"></div>
        <form id="ballForm">
          <label>Runs off bat <input type="number" name="runs" value="0" min="0" max="6" /></label>
          <label>Extra type
            <select name="extraType">
              <option value="">None</option>
              <option value="wide">Wide</option>
              <option value="no-ball">No-ball</option>
            </select>
          </label>
          <label>Extra runs <input type="number" name="extraRuns" value="0" min="0" max="5" /></label>
          <label><input type="checkbox" name="isWicket" /> Wicket</label>
          <label>Next batsman (if wicket)
            <select name="nextStrikerId">
              <option value="">Not set</option>
              ${allPlayers.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
            </select>
          </label>
          <label>Bowler
            <select name="bowlerId">
              <option value="">Keep existing bowler</option>
              ${allPlayers.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
            </select>
          </label>
          <label>Dismissal text <input name="dismissalText" placeholder="e.g. c Rahul b Bumrah" /></label>
          <button type="submit">Record Ball</button>
        </form>
      </div>

      <div class="card">
        <h3>Recent Balls</h3>
        <div class="ball-feed">
          ${data.recentBalls
            .map(
              (b) => `
            <div class="ball-item">
              <strong>#${b.ball_number}</strong> ${esc(b.striker_name || 'Unknown')} vs ${esc(
                b.bowler_name || 'Unknown'
              )} — ${b.runs_off_bat}${b.extra_type ? ` + ${b.extra_runs} ${esc(b.extra_type)}` : ''}
              ${b.is_wicket ? ` | WICKET ${esc(b.dismissal_text || '')}` : ''}
              ${b.legal_ball ? '' : ' | (extra ball)'}
            </div>`
            )
            .join('') || '<p class="muted">No balls yet.</p>'}
        </div>
      </div>
    `;

    document.getElementById('ballForm').onsubmit = async (e) => {
      e.preventDefault();
      setError('');
      const body = {
        runs: Number(e.target.runs.value || 0),
        extraType: e.target.extraType.value || null,
        extraRuns: Number(e.target.extraRuns.value || 0),
        isWicket: e.target.isWicket.checked,
        nextStrikerId: e.target.nextStrikerId.value ? Number(e.target.nextStrikerId.value) : null,
        bowlerId: e.target.bowlerId.value ? Number(e.target.bowlerId.value) : null,
        dismissalText: e.target.dismissalText.value || null,
      };

      try {
        await api(`/api/matches/${matchId}/balls`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        renderMatchDetail(matchId);
      } catch (err) {
        setError(err.message);
      }
    };
  } catch (err) {
    app.innerHTML = `<div class="card error">${esc(err.message)}</div>`;
  }
}

window.addEventListener('hashchange', route);
route();
