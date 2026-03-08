const path = require('path');
const express = require('express');
const { initDb, run, get, all } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.ENTERPRISE_API_KEY || '';
const REQUIRE_API_KEY = String(process.env.REQUIRE_API_KEY || '').toLowerCase() === 'true';

app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  req.requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  res.setHeader('x-request-id', req.requestId);
  next();
});
app.use((req, _res, next) => {
  const started = Date.now();
  req.on('end', () => {
    const ms = Date.now() - started;
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} (${ms}ms) #${req.requestId}`);
  });
  next();
});
app.use(express.static(path.join(__dirname, '..', 'public')));

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

function toOvers(legalBalls) {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

function sanitizeText(v, max = 120) {
  return String(v || '').trim().slice(0, max);
}

const ROLE_PERMISSIONS = {
  viewer: ['read'],
  scorer: ['read', 'score', 'sync'],
  admin: ['read', 'score', 'sync', 'manage', 'governance'],
};

function requireWriteAccess(req, res, next) {
  if ((REQUIRE_API_KEY || API_KEY) && req.method !== 'GET') {
    const provided = req.headers['x-api-key'];
    if (!provided || provided !== API_KEY) return res.status(401).json({ error: 'Unauthorized' });
  }

  const role = String(req.headers['x-role'] || 'viewer').toLowerCase();
  if (!ROLE_PERMISSIONS[role]) {
    return res.status(403).json({ error: 'Invalid role. Use x-role: viewer|scorer|admin' });
  }
  if (req.method !== 'GET' && role === 'viewer') {
    return res.status(403).json({ error: 'Insufficient role. Viewer is read-only' });
  }

  req.actorRole = role;
  req.actor = sanitizeText(req.headers['x-actor'] || 'anonymous', 80);
  req.permissions = ROLE_PERMISSIONS[role];
  next();
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (req.permissions?.includes(permission)) return next();
    return res.status(403).json({ error: `Role ${req.actorRole || 'viewer'} cannot perform ${permission}` });
  };
}

async function writeAuditLog(req, entityType, entityId, action, payload) {
  try {
    await run(
      `INSERT INTO audit_logs(request_id, actor, actor_role, action, entity_type, entity_id, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.requestId || null, req.actor || 'anonymous', req.actorRole || 'viewer', action, entityType, String(entityId || ''), JSON.stringify(payload || {})]
    );
  } catch (e) {
    console.error('audit-log-failed', e.message);
  }
}

function normalizePlayerPayload(body) {
  const name = sanitizeText(body.name, 60);
  const role = sanitizeText(body.role, 40) || null;
  const battingStyle = sanitizeText(body.battingStyle, 40) || null;
  const bowlingStyle = sanitizeText(body.bowlingStyle, 40) || null;
  const notes = sanitizeText(body.notes, 300) || null;
  const contact = sanitizeText(body.contact, 120) || null;

  return { name, role, battingStyle, bowlingStyle, notes, contact };
}

async function getMatchScore(matchId) {
  const score = await get(
    `SELECT
      COALESCE(SUM(runs_off_bat + extra_runs), 0) AS total_runs,
      COALESCE(SUM(CASE WHEN is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
      COALESCE(SUM(CASE WHEN legal_ball = 1 THEN 1 ELSE 0 END), 0) AS legal_balls
     FROM balls WHERE match_id = ?`,
    [matchId]
  );

  return {
    total: score.total_runs,
    wickets: score.wickets,
    legalBalls: score.legal_balls,
    overs: toOvers(score.legal_balls),
  };
}

async function getBatsmanStats(matchId, playerId) {
  if (!playerId) return null;
  const p = await get('SELECT id, name FROM players WHERE id = ?', [playerId]);
  if (!p) return null;

  const stat = await get(
    `SELECT
      COALESCE(SUM(runs_off_bat), 0) AS runs,
      COALESCE(SUM(CASE WHEN legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls
     FROM balls
     WHERE match_id = ? AND striker_id = ?`,
    [matchId, playerId]
  );

  return {
    id: p.id,
    name: p.name,
    runs: stat.runs,
    balls: stat.balls,
  };
}

async function isPlayerInTeam(playerId, teamId) {
  const row = await get('SELECT 1 FROM team_players WHERE team_id = ? AND player_id = ?', [teamId, playerId]);
  return Boolean(row);
}

app.get('/health/live', (_req, res) => res.json({ ok: true, service: 'cricket-mvp' }));
app.get('/health/ready', async (_req, res) => {
  try {
    await get('SELECT 1 as ok');
    res.json({ ok: true });
  } catch (_e) {
    res.status(503).json({ ok: false });
  }
});

app.use('/api', requireWriteAccess);

app.get('/api/session', (req, res) => {
  res.json({
    actor: req.actor,
    role: req.actorRole,
    permissions: req.permissions,
    apiKeyRequired: Boolean(REQUIRE_API_KEY || API_KEY),
  });
});

app.get('/api/teams', async (_req, res, next) => {
  try {
    const teams = await all('SELECT id, name, created_at FROM teams ORDER BY name ASC');
    res.json(teams);
  } catch (e) {
    next(e);
  }
});

app.post('/api/teams', requirePermission('manage'), async (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name, 60);
    if (!name) return badRequest(res, 'Team name is required');

    const result = await run('INSERT INTO teams(name) VALUES (?)', [name]);
    const team = await get('SELECT id, name, created_at FROM teams WHERE id = ?', [result.id]);
    await writeAuditLog(req, 'team', team.id, 'team.create', { name: team.name });
    res.status(201).json(team);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return badRequest(res, 'Team already exists');
    next(e);
  }
});

app.get('/api/players/master', async (_req, res, next) => {
  try {
    const players = await all(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at
       FROM players ORDER BY name ASC`
    );
    res.json(players);
  } catch (e) {
    next(e);
  }
});

app.post('/api/players/master', requirePermission('manage'), async (req, res, next) => {
  try {
    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return badRequest(res, 'Player name is required');

    const result = await run(
      `INSERT INTO players(name, role, batting_style, bowling_style, notes, contact)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact]
    );

    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at
       FROM players WHERE id = ?`,
      [result.id]
    );
    await writeAuditLog(req, 'player', player.id, 'player.create', { name: player.name });
    res.status(201).json(player);
  } catch (e) {
    next(e);
  }
});

app.put('/api/players/master/:id', requirePermission('manage'), async (req, res, next) => {
  try {
    const playerId = Number(req.params.id);
    if (!playerId) return badRequest(res, 'Invalid player id');

    const exists = await get('SELECT id FROM players WHERE id = ?', [playerId]);
    if (!exists) return res.status(404).json({ error: 'Player not found' });

    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return badRequest(res, 'Player name is required');

    await run(
      `UPDATE players
       SET name = ?, role = ?, batting_style = ?, bowling_style = ?, notes = ?, contact = ?
       WHERE id = ?`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact, playerId]
    );

    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at
       FROM players WHERE id = ?`,
      [playerId]
    );
    await writeAuditLog(req, 'player', player.id, 'player.update', { name: player.name });
    res.json(player);
  } catch (e) {
    next(e);
  }
});

// Backward compatible endpoint: team players list
app.get('/api/players', async (req, res, next) => {
  try {
    const teamId = Number(req.query.teamId || 0);
    if (!teamId) return badRequest(res, 'teamId query parameter is required');

    const players = await all(
      `SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style, p.notes, p.contact, p.created_at,
              ? AS team_id
       FROM team_players tp
       JOIN players p ON p.id = tp.player_id
       WHERE tp.team_id = ?
       ORDER BY p.name ASC`,
      [teamId, teamId]
    );
    res.json(players);
  } catch (e) {
    next(e);
  }
});

// Backward compatible endpoint: create player + assign to team
app.post('/api/players', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.body.teamId);
    if (!teamId) return badRequest(res, 'Valid teamId is required');

    const team = await get('SELECT id FROM teams WHERE id = ?', [teamId]);
    if (!team) return badRequest(res, 'Team not found');

    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return badRequest(res, 'Player name is required');

    const created = await run(
      `INSERT INTO players(name, role, batting_style, bowling_style, notes, contact)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact]
    );

    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [teamId, created.id]);

    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at
       FROM players WHERE id = ?`,
      [created.id]
    );
    res.status(201).json({ ...player, team_id: teamId });
  } catch (e) {
    next(e);
  }
});

app.post('/api/teams/:id/players', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    const playerId = Number(req.body.playerId);
    if (!teamId || !playerId) return badRequest(res, 'Valid teamId and playerId are required');

    const [team, player] = await Promise.all([
      get('SELECT id FROM teams WHERE id = ?', [teamId]),
      get('SELECT id FROM players WHERE id = ?', [playerId]),
    ]);

    if (!team) return badRequest(res, 'Team not found');
    if (!player) return badRequest(res, 'Player not found');

    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [teamId, playerId]);
    await writeAuditLog(req, 'team_player', `${teamId}:${playerId}`, 'team.assign-player', { teamId, playerId });
    res.status(201).json({ ok: true });
  } catch (e) {
    next(e);
  }
});

app.delete('/api/teams/:id/players/:playerId', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    const playerId = Number(req.params.playerId);
    if (!teamId || !playerId) return badRequest(res, 'Invalid team/player id');

    await run('DELETE FROM team_players WHERE team_id = ? AND player_id = ?', [teamId, playerId]);
    await writeAuditLog(req, 'team_player', `${teamId}:${playerId}`, 'team.unassign-player', { teamId, playerId });
    res.json({ ok: true, message: 'Player unassigned from team. Master profile kept.' });
  } catch (e) {
    next(e);
  }
});

app.post('/api/matches', requirePermission('score'), async (req, res, next) => {
  try {
    const teamAId = Number(req.body.teamAId);
    const teamBId = Number(req.body.teamBId);
    const oversLimit = Number(req.body.oversLimit || 20);
    const strikerId = req.body.strikerId ? Number(req.body.strikerId) : null;
    const nonStrikerId = req.body.nonStrikerId ? Number(req.body.nonStrikerId) : null;
    const bowlerId = req.body.bowlerId ? Number(req.body.bowlerId) : null;

    if (!teamAId || !teamBId || teamAId === teamBId) {
      return badRequest(res, 'Select two different teams');
    }
    if (!Number.isInteger(oversLimit) || oversLimit < 1 || oversLimit > 50) {
      return badRequest(res, 'oversLimit must be an integer between 1 and 50');
    }

    const teams = await all('SELECT id FROM teams WHERE id IN (?, ?)', [teamAId, teamBId]);
    if (teams.length !== 2) return badRequest(res, 'One or both teams do not exist');

    if (strikerId && !(await isPlayerInTeam(strikerId, teamAId))) {
      return badRequest(res, 'Striker must belong to Team A');
    }
    if (nonStrikerId && !(await isPlayerInTeam(nonStrikerId, teamAId))) {
      return badRequest(res, 'Non-striker must belong to Team A');
    }
    if (bowlerId && !(await isPlayerInTeam(bowlerId, teamBId))) {
      return badRequest(res, 'Bowler must belong to Team B');
    }

    const result = await run(
      `INSERT INTO matches(
        team_a_id, team_b_id, overs_limit,
        current_batsman_id, non_striker_id, current_bowler_id,
        opening_striker_id, opening_non_striker_id, opening_bowler_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [teamAId, teamBId, oversLimit, strikerId, nonStrikerId, bowlerId, strikerId, nonStrikerId, bowlerId]
    );

    const match = await get('SELECT * FROM matches WHERE id = ?', [result.id]);
    await writeAuditLog(req, 'match', match.id, 'match.create', { teamAId, teamBId, oversLimit });
    res.status(201).json(match);
  } catch (e) {
    next(e);
  }
});

app.get('/api/matches', async (_req, res, next) => {
  try {
    const matches = await all(
      `SELECT m.id, m.overs_limit, m.status, m.created_at,
              ta.name AS team_a_name,
              tb.name AS team_b_name
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       ORDER BY m.id DESC`
    );

    const output = [];
    for (const match of matches) {
      const score = await getMatchScore(match.id);
      output.push({ ...match, score });
    }

    res.json(output);
  } catch (e) {
    next(e);
  }
});

app.get('/api/matches/:id', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return badRequest(res, 'Invalid match id');

    const match = await get(
      `SELECT m.*, ta.name AS team_a_name, tb.name AS team_b_name
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       WHERE m.id = ?`,
      [matchId]
    );
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const score = await getMatchScore(matchId);
    const striker = await getBatsmanStats(matchId, match.current_batsman_id);
    const nonStriker = await getBatsmanStats(matchId, match.non_striker_id);

    const [teamAPlayers, teamBPlayers, balls] = await Promise.all([
      all(
        `SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style
         FROM team_players tp JOIN players p ON p.id = tp.player_id
         WHERE tp.team_id = ? ORDER BY p.name`,
        [match.team_a_id]
      ),
      all(
        `SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style
         FROM team_players tp JOIN players p ON p.id = tp.player_id
         WHERE tp.team_id = ? ORDER BY p.name`,
        [match.team_b_id]
      ),
      all(
        `SELECT b.*, p.name AS striker_name, bw.name AS bowler_name
         FROM balls b
         LEFT JOIN players p ON p.id = b.striker_id
         LEFT JOIN players bw ON bw.id = b.bowler_id
         WHERE b.match_id = ?
         ORDER BY b.ball_number DESC
         LIMIT 30`,
        [matchId]
      ),
    ]);

    res.json({
      match,
      score,
      currentBatsmen: { striker, nonStriker },
      teams: {
        battingPlayers: teamAPlayers,
        bowlingPlayers: teamBPlayers,
      },
      recentBalls: balls,
    });
  } catch (e) {
    next(e);
  }
});

app.post('/api/matches/:id/balls', requirePermission('score'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return badRequest(res, 'Invalid match id');

    const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.status === 'COMPLETED') return badRequest(res, 'Match is already completed');

    const runs = Number(req.body.runs ?? 0);
    const isWicket = Boolean(req.body.isWicket);
    const extraType = req.body.extraType ? String(req.body.extraType) : null;
    const extraRuns = Number(req.body.extraRuns ?? 0);
    const dismissalText = sanitizeText(req.body.dismissalText, 140) || null;
    const nextStrikerId = req.body.nextStrikerId ? Number(req.body.nextStrikerId) : null;
    const bowlerId = req.body.bowlerId ? Number(req.body.bowlerId) : match.current_bowler_id;
    const clientEventId = sanitizeText(req.body.clientEventId, 80) || null;

    if (clientEventId) {
      const existing = await get('SELECT ball_number FROM balls WHERE match_id = ? AND client_event_id = ?', [matchId, clientEventId]);
      if (existing) {
        const score = await getMatchScore(matchId);
        return res.status(200).json({ message: 'Duplicate event ignored', duplicate: true, ballNumber: existing.ball_number, score });
      }
    }

    if (!Number.isInteger(runs) || runs < 0 || runs > 6) {
      return badRequest(res, 'runs must be an integer between 0 and 6');
    }
    if (!Number.isInteger(extraRuns) || extraRuns < 0 || extraRuns > 5) {
      return badRequest(res, 'extraRuns must be an integer between 0 and 5');
    }
    if (extraType && !['wide', 'no-ball'].includes(extraType)) {
      return badRequest(res, "extraType must be 'wide', 'no-ball', or empty");
    }
    if (!match.current_batsman_id || !match.non_striker_id) {
      return badRequest(res, 'Please set both striker and non-striker before scoring');
    }

    const legalBall = extraType ? 0 : 1;
    const lastBall = await get('SELECT COALESCE(MAX(ball_number), 0) AS maxBall FROM balls WHERE match_id = ?', [
      matchId,
    ]);
    const ballNumber = lastBall.maxBall + 1;

    let striker = match.current_batsman_id;
    let nonStriker = match.non_striker_id;

    const totalRunsThisBall = runs + extraRuns;
    if (totalRunsThisBall % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (isWicket) {
      striker = nextStrikerId || null;
    }

    const scoreBeforeStatus = await getMatchScore(matchId);
    const legalBallsAfterThis = scoreBeforeStatus.legalBalls + (legalBall ? 1 : 0);
    if (legalBall && legalBallsAfterThis % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    const projectedWickets = scoreBeforeStatus.wickets + (isWicket ? 1 : 0);
    const isInningsComplete = legalBallsAfterThis >= match.overs_limit * 6 || projectedWickets >= 10;

    await run(
      `INSERT INTO balls(
        match_id, ball_number, striker_id, bowler_id, runs_off_bat, extra_type,
        extra_runs, is_wicket, dismissal_text, legal_ball,
        prev_striker_id, prev_non_striker_id, prev_bowler_id,
        next_striker_id, next_non_striker_id, next_bowler_id, client_event_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        matchId,
        ballNumber,
        match.current_batsman_id,
        bowlerId,
        runs,
        extraType,
        extraRuns,
        isWicket ? 1 : 0,
        dismissalText,
        legalBall,
        match.current_batsman_id,
        match.non_striker_id,
        match.current_bowler_id,
        striker,
        nonStriker,
        bowlerId,
        clientEventId,
      ]
    );

    await run(
      `UPDATE matches
       SET current_batsman_id = ?,
           non_striker_id = ?,
           current_bowler_id = ?,
           status = ?
       WHERE id = ?`,
      [striker, nonStriker, bowlerId, isInningsComplete ? 'COMPLETED' : 'LIVE', matchId]
    );

    const updated = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    const score = await getMatchScore(matchId);
    await writeAuditLog(req, 'ball', `${matchId}:${ballNumber}`, 'ball.record', { matchId, ballNumber, runs, extraType, extraRuns, isWicket });
    res.status(201).json({ message: 'Ball recorded', match: updated, score });
  } catch (e) {
    next(e);
  }
});

app.post('/api/matches/:id/balls/undo', requirePermission('score'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return badRequest(res, 'Invalid match id');

    const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const lastBall = await get('SELECT * FROM balls WHERE match_id = ? ORDER BY ball_number DESC LIMIT 1', [matchId]);
    if (!lastBall) return badRequest(res, 'No balls to undo');

    await run('DELETE FROM balls WHERE id = ?', [lastBall.id]);

    const scoreAfterUndo = await getMatchScore(matchId);
    const status =
      scoreAfterUndo.legalBalls >= match.overs_limit * 6 || scoreAfterUndo.wickets >= 10 ? 'COMPLETED' : 'LIVE';

    await run(
      `UPDATE matches
       SET current_batsman_id = ?, non_striker_id = ?, current_bowler_id = ?, status = ?
       WHERE id = ?`,
      [lastBall.prev_striker_id, lastBall.prev_non_striker_id, lastBall.prev_bowler_id, status, matchId]
    );

    const updated = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    await writeAuditLog(req, 'ball', `${matchId}:${lastBall.ball_number}`, 'ball.undo', { matchId, ballNumber: lastBall.ball_number });
    res.json({ message: 'Last ball undone', match: updated, score: scoreAfterUndo });
  } catch (e) {
    next(e);
  }
});

app.post('/api/matches/:id/sync', requirePermission('sync'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    const events = Array.isArray(req.body.events) ? req.body.events.slice(0, 200) : [];
    if (!matchId) return badRequest(res, 'Invalid match id');
    if (!events.length) return badRequest(res, 'events array is required');

    const results = [];
    for (const event of events) {
      const eventId = sanitizeText(event.clientEventId, 80);
      const type = sanitizeText(event.type || 'ball.record', 40) || 'ball.record';
      if (!eventId) {
        results.push({ clientEventId: '', ok: false, error: 'clientEventId is required' });
        continue;
      }

      const existing = await get('SELECT status, response_json, error_text FROM sync_events WHERE match_id = ? AND client_event_id = ?', [matchId, eventId]);
      if (existing) {
        results.push({ clientEventId: eventId, ok: existing.status === 'applied', duplicate: true, error: existing.error_text || null });
        continue;
      }

      try {
        const payload = {
          ...event.payload,
          clientEventId: eventId,
        };

        let responseBody = null;
        if (type === 'ball.record') {
          const syncRes = await fetch(`http://127.0.0.1:${PORT}/api/matches/${matchId}/balls`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-role': req.actorRole || 'scorer',
              'x-actor': req.actor || 'sync-agent',
              ...(API_KEY ? { 'x-api-key': API_KEY } : {}),
            },
            body: JSON.stringify(payload),
          });
          const data = await syncRes.json().catch(() => ({}));
          responseBody = { statusCode: syncRes.status, data };
        }

        if (!responseBody || responseBody.statusCode >= 400) {
          throw new Error(responseBody?.data?.error || 'sync apply failed');
        }

        await run(
          `INSERT INTO sync_events(match_id, client_event_id, event_type, status, request_json, response_json, actor)
           VALUES (?, ?, ?, 'applied', ?, ?, ?)`,
          [matchId, eventId, type, JSON.stringify(event || {}), JSON.stringify(responseBody.data || {}), req.actor || 'anonymous']
        );
        results.push({ clientEventId: eventId, ok: true, status: 'applied' });
      } catch (err) {
        await run(
          `INSERT INTO sync_events(match_id, client_event_id, event_type, status, request_json, error_text, actor)
           VALUES (?, ?, ?, 'failed', ?, ?, ?)`,
          [matchId, eventId, type, JSON.stringify(event || {}), String(err.message || err), req.actor || 'anonymous']
        );
        results.push({ clientEventId: eventId, ok: false, error: String(err.message || err) });
      }
    }

    await writeAuditLog(req, 'sync', String(matchId), 'match.sync', { events: events.length, applied: results.filter((r) => r.ok).length });
    res.json({ ok: true, results });
  } catch (e) {
    next(e);
  }
});

app.get('/api/matches/:id/recovery', requirePermission('sync'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return badRequest(res, 'Invalid match id');

    const [lastBall, failed, score] = await Promise.all([
      get('SELECT ball_number, created_at, striker_id, bowler_id FROM balls WHERE match_id = ? ORDER BY ball_number DESC LIMIT 1', [matchId]),
      all(`SELECT client_event_id, error_text, created_at FROM sync_events WHERE match_id = ? AND status = 'failed' ORDER BY id DESC LIMIT 10`, [matchId]),
      getMatchScore(matchId),
    ]);

    res.json({
      matchId,
      score,
      checkpoint: lastBall || null,
      failedSyncEvents: failed,
      suggestedAction: failed.length ? 'Retry failed events from local outbox' : 'No failed sync events',
    });
  } catch (e) {
    next(e);
  }
});

app.get('/api/analytics', async (_req, res, next) => {
  try {
    const [teamTotals, playerBatting, recentMatches, scoringPressure, wicketPhases] = await Promise.all([
      all(
        `SELECT t.id AS team_id, t.name,
                COALESCE(SUM(CASE WHEN m.id IS NOT NULL THEN 1 ELSE 0 END), 0) AS total_matches
         FROM teams t
         LEFT JOIN matches m ON m.team_a_id = t.id OR m.team_b_id = t.id
         GROUP BY t.id, t.name
         ORDER BY total_matches DESC, t.name ASC`
      ),
      all(
        `SELECT p.id AS player_id, p.name,
                COALESCE(SUM(b.runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls
         FROM players p
         LEFT JOIN balls b ON b.striker_id = p.id
         GROUP BY p.id, p.name
         HAVING runs > 0 OR balls > 0
         ORDER BY runs DESC, balls ASC, p.name ASC`
      ),
      all(
        `SELECT m.id, m.status, m.created_at, m.overs_limit,
                ta.name AS team_a_name, tb.name AS team_b_name,
                COALESCE(SUM(b.runs_off_bat + b.extra_runs), 0) AS total_runs,
                COALESCE(SUM(CASE WHEN b.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS legal_balls
         FROM matches m
         JOIN teams ta ON ta.id = m.team_a_id
         JOIN teams tb ON tb.id = m.team_b_id
         LEFT JOIN balls b ON b.match_id = m.id
         GROUP BY m.id
         ORDER BY m.id DESC
         LIMIT 8`
      ),
      all(
        `SELECT m.id as match_id,
                ROUND((COALESCE(SUM(b.runs_off_bat + b.extra_runs),0) * 6.0) / NULLIF(COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END),0), 0), 2) AS run_rate
         FROM matches m
         LEFT JOIN balls b ON b.match_id = m.id
         GROUP BY m.id
         ORDER BY m.id DESC
         LIMIT 8`
      ),
      all(
        `SELECT m.id as match_id,
                COALESCE(SUM(CASE WHEN b.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets
         FROM matches m
         LEFT JOIN balls b ON b.match_id = m.id
         GROUP BY m.id
         ORDER BY m.id DESC
         LIMIT 8`
      ),
    ]);

    const playerWithSR = playerBatting.map((p) => ({
      ...p,
      strikeRate: p.balls > 0 ? Number(((p.runs * 100) / p.balls).toFixed(2)) : null,
    }));

    const recent = recentMatches.map((m) => ({
      ...m,
      overs: toOvers(m.legal_balls),
      summary: `${m.team_a_name} vs ${m.team_b_name} · ${m.total_runs}/${m.wickets} in ${toOvers(m.legal_balls)} overs`,
    }));

    res.json({
      teamTotals,
      playerBatting: playerWithSR,
      recentMatches: recent,
      widgets: {
        runRateByMatch: scoringPressure,
        wicketsByMatch: wicketPhases,
      },
    });
  } catch (e) {
    next(e);
  }
});

app.get('/api/audit-logs', requirePermission('governance'), async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 100), 500);
    const rows = await all(
      `SELECT id, request_id, actor, actor_role, action, entity_type, entity_id, payload_json, created_at
       FROM audit_logs ORDER BY id DESC LIMIT ?`,
      [limit]
    );
    res.json(rows.map((r) => ({ ...r, payload: r.payload_json ? JSON.parse(r.payload_json) : null })));
  } catch (e) {
    next(e);
  }
});

app.get('/api/metrics', async (_req, res, next) => {
  try {
    const [teams, players, matches, balls] = await Promise.all([
      get('SELECT COUNT(*) AS v FROM teams'),
      get('SELECT COUNT(*) AS v FROM players'),
      get('SELECT COUNT(*) AS v FROM matches'),
      get('SELECT COUNT(*) AS v FROM balls'),
    ]);
    res.json({ teams: teams.v, players: players.v, matches: matches.v, balls: balls.v });
  } catch (e) {
    next(e);
  }
});

app.get('/{*any}', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Cricket MVP running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database', err);
    process.exit(1);
  });
