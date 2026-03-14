'use strict';
const path = require('path');
const express = require('express');
const { initDb, run, get, all, transaction } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.ENTERPRISE_API_KEY || '';
const REQUIRE_API_KEY = String(process.env.REQUIRE_API_KEY || '').toLowerCase() === 'true';

// ─── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  req.requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  res.setHeader('x-request-id', req.requestId);
  next();
});

app.use((req, _res, next) => {
  const started = Date.now();
  req.on('end', () => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} (${Date.now() - started}ms) #${req.requestId}`);
  });
  next();
});

// In-memory rate limiting — no external deps
const _rateLimitStore = new Map();
setInterval(() => {
  const threshold = Math.floor(Date.now() / 60000) - 2;
  for (const k of _rateLimitStore.keys()) {
    if (parseInt(k.split(':').pop()) < threshold) _rateLimitStore.delete(k);
  }
}, 5 * 60 * 1000);

function makeRateLimit(maxPerMinute) {
  return (req, res, next) => {
    const key = (req.ip || 'anon') + ':' + Math.floor(Date.now() / 60000);
    const n = (_rateLimitStore.get(key) || 0) + 1;
    _rateLimitStore.set(key, n);
    if (n > maxPerMinute) {
      return res.status(429).json({ error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' });
    }
    next();
  };
}

app.use(makeRateLimit(200));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ─── Helpers ───────────────────────────────────────────────────────────────────
function apiError(res, status, message, code) {
  return res.status(status).json({ error: message, code: code || 'ERROR' });
}

function toOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function sanitizeText(v, max = 120) {
  return String(v || '').trim().slice(0, max);
}

function generateCommentary(ball, strikerName, bowlerName) {
  const s = strikerName || 'Batsman';
  const b = bowlerName || 'Bowler';
  if (ball.is_wicket) {
    return `WICKET! ${s} is OUT! ${ball.dismissal_text ? ball.dismissal_text + '.' : 'The fielding side celebrates!'}`;
  }
  if (ball.extra_type === 'wide') return `Wide! ${b} strays outside the line. Extra run added.`;
  if (ball.extra_type === 'no-ball') return `No-ball from ${b}! Overstepped — free hit coming up!`;
  const sixMsgs = [
    `SIX! ${s} launches ${b} clean out of the ground! Maximum!`,
    `SIX! What a shot from ${s}! That's gone all the way!`,
    `HUGE SIX from ${s}! ${b} watches it sail into the crowd!`,
  ];
  if (ball.runs_off_bat === 6) return sixMsgs[ball.ball_number % sixMsgs.length];
  const fourMsgs = [
    `FOUR! ${s} finds the gap beautifully. Races to the boundary!`,
    `FOUR! Crisp timing from ${s} — too quick for the fielder!`,
    `FOUR! ${s} cuts hard past point. Brilliant shot!`,
  ];
  if (ball.runs_off_bat === 4) return fourMsgs[ball.ball_number % fourMsgs.length];
  if (ball.runs_off_bat === 3) return `Three runs! Great running between the wickets by ${s}.`;
  if (ball.runs_off_bat === 2) return `Two runs. Pushed into the gap, they rotate the strike.`;
  if (ball.runs_off_bat === 1) return `Single taken. ${s} keeps the scoreboard ticking.`;
  return `Dot ball. Excellent delivery from ${b} — well defended.`;
}

function detectMilestones(runsBefore, runsAfter, wicketsBefore, wicketsAfter, strikerName, bowlerName) {
  const milestones = [];
  for (const mark of [25, 50, 75, 100, 150]) {
    if (runsBefore < mark && runsAfter >= mark) {
      const label = mark === 100 ? 'CENTURY!' : mark === 50 ? 'FIFTY!' : `${mark} up!`;
      milestones.push({ type: 'BATTING_MILESTONE', mark, message: `${label} ${strikerName} reaches ${mark} runs!` });
    }
  }
  for (const mark of [3, 5]) {
    if (wicketsBefore < mark && wicketsAfter >= mark) {
      const label = mark === 5 ? 'Five-wicket haul!' : 'Three-wicket haul!';
      milestones.push({ type: 'BOWLING_MILESTONE', mark, message: `${label} ${bowlerName} is on fire!` });
    }
  }
  return milestones;
}

// ─── RBAC ─────────────────────────────────────────────────────────────────────
const ROLE_PERMISSIONS = {
  viewer: ['read'],
  scorer: ['read', 'score', 'sync'],
  admin: ['read', 'score', 'sync', 'manage', 'governance'],
};

function requireWriteAccess(req, res, next) {
  if ((REQUIRE_API_KEY || API_KEY) && req.method !== 'GET') {
    const provided = req.headers['x-api-key'];
    if (!provided || provided !== API_KEY) {
      return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }
  }
  const role = String(req.headers['x-role'] || 'viewer').toLowerCase();
  if (!ROLE_PERMISSIONS[role]) {
    return apiError(res, 403, 'Invalid role. Use x-role: viewer|scorer|admin', 'INVALID_ROLE');
  }
  if (req.method !== 'GET' && role === 'viewer') {
    return apiError(res, 403, 'Viewer role is read-only', 'PERMISSION_DENIED');
  }
  req.actorRole = role;
  req.actor = sanitizeText(req.headers['x-actor'] || 'anonymous', 80);
  req.permissions = ROLE_PERMISSIONS[role];
  next();
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (req.permissions?.includes(permission)) return next();
    return apiError(res, 403, `Role '${req.actorRole}' cannot perform '${permission}'`, 'PERMISSION_DENIED');
  };
}

async function writeAuditLog(req, entityType, entityId, action, payload) {
  try {
    await run(
      `INSERT INTO audit_logs(request_id, actor, actor_role, action, entity_type, entity_id, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.requestId || null, req.actor || 'anonymous', req.actorRole || 'viewer', action, entityType,
       String(entityId || ''), JSON.stringify(payload || {})]
    );
  } catch (e) {
    console.error('audit-log-failed', e.message);
  }
}

function normalizePlayerPayload(body) {
  return {
    name: sanitizeText(body.name, 60),
    role: sanitizeText(body.role, 40) || null,
    battingStyle: sanitizeText(body.battingStyle, 40) || null,
    bowlingStyle: sanitizeText(body.bowlingStyle, 40) || null,
    notes: sanitizeText(body.notes, 300) || null,
    contact: sanitizeText(body.contact, 120) || null,
  };
}

async function getMatchScore(matchId) {
  const score = await get(
    `SELECT COALESCE(SUM(runs_off_bat + extra_runs), 0) AS total_runs,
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
    `SELECT COALESCE(SUM(runs_off_bat), 0) AS runs,
            COALESCE(SUM(CASE WHEN legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls,
            COALESCE(SUM(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
            COALESCE(SUM(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes
     FROM balls WHERE match_id = ? AND striker_id = ?`,
    [matchId, playerId]
  );
  return {
    id: p.id, name: p.name,
    runs: stat.runs, balls: stat.balls, fours: stat.fours, sixes: stat.sixes,
    strikeRate: stat.balls > 0 ? Number(((stat.runs * 100) / stat.balls).toFixed(1)) : 0,
  };
}

async function getBowlerStats(matchId, playerId) {
  if (!playerId) return null;
  const p = await get('SELECT id, name FROM players WHERE id = ?', [playerId]);
  if (!p) return null;
  const stat = await get(
    `SELECT COALESCE(SUM(runs_off_bat + extra_runs), 0) AS runs_conceded,
            COALESCE(SUM(CASE WHEN is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
            COALESCE(SUM(legal_ball), 0) AS legal_balls,
            COALESCE(SUM(CASE WHEN extra_type = 'wide' THEN 1 ELSE 0 END), 0) AS wides,
            COALESCE(SUM(CASE WHEN extra_type = 'no-ball' THEN 1 ELSE 0 END), 0) AS no_balls
     FROM balls WHERE match_id = ? AND bowler_id = ?`,
    [matchId, playerId]
  );
  return {
    id: p.id, name: p.name, overs: toOvers(stat.legal_balls),
    wickets: stat.wickets, runsConceded: stat.runs_conceded,
    economy: stat.legal_balls > 0 ? Number(((stat.runs_conceded * 6) / stat.legal_balls).toFixed(2)) : 0,
    wides: stat.wides, noBalls: stat.no_balls,
  };
}

async function isPlayerInTeam(playerId, teamId) {
  const row = await get('SELECT 1 FROM team_players WHERE team_id = ? AND player_id = ?', [teamId, playerId]);
  return Boolean(row);
}

// ─── Core ball recording — shared by POST /balls and sync endpoint ─────────────
async function recordBallDirect(matchId, body, actor, actorRole, requestId) {
  const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
  if (!match) return { statusCode: 404, body: { error: 'Match not found', code: 'MATCH_NOT_FOUND' } };
  if (match.status === 'COMPLETED') {
    return { statusCode: 400, body: { error: 'Match is already completed', code: 'MATCH_COMPLETED' } };
  }

  const runs = Number(body.runs ?? 0);
  const isWicket = Boolean(body.isWicket);
  const extraType = body.extraType ? String(body.extraType) : null;
  const extraRuns = Number(body.extraRuns ?? 0);
  const dismissalText = sanitizeText(body.dismissalText, 140) || null;
  const nextStrikerId = body.nextStrikerId ? Number(body.nextStrikerId) : null;
  const bowlerId = body.bowlerId ? Number(body.bowlerId) : match.current_bowler_id;
  const clientEventId = sanitizeText(body.clientEventId, 80) || null;

  if (clientEventId) {
    const existing = await get(
      'SELECT ball_number FROM balls WHERE match_id = ? AND client_event_id = ?',
      [matchId, clientEventId]
    );
    if (existing) {
      const score = await getMatchScore(matchId);
      return { statusCode: 200, body: { message: 'Duplicate event ignored', duplicate: true, ballNumber: existing.ball_number, score } };
    }
  }

  if (!Number.isInteger(runs) || runs < 0 || runs > 6) {
    return { statusCode: 400, body: { error: 'runs must be an integer between 0 and 6', code: 'VALIDATION_ERROR' } };
  }
  if (!Number.isInteger(extraRuns) || extraRuns < 0 || extraRuns > 5) {
    return { statusCode: 400, body: { error: 'extraRuns must be an integer between 0 and 5', code: 'VALIDATION_ERROR' } };
  }
  if (extraType && !['wide', 'no-ball'].includes(extraType)) {
    return { statusCode: 400, body: { error: "extraType must be 'wide', 'no-ball', or empty", code: 'VALIDATION_ERROR' } };
  }
  if (!match.current_batsman_id || !match.non_striker_id) {
    return { statusCode: 400, body: { error: 'Set both striker and non-striker before scoring', code: 'LINEUP_INCOMPLETE' } };
  }

  const legalBall = extraType ? 0 : 1;
  const lastBall = await get('SELECT COALESCE(MAX(ball_number), 0) AS maxBall FROM balls WHERE match_id = ?', [matchId]);
  const ballNumber = lastBall.maxBall + 1;

  let striker = match.current_batsman_id;
  let nonStriker = match.non_striker_id;

  const totalRunsThisBall = runs + extraRuns;
  if (totalRunsThisBall % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
  if (isWicket) striker = nextStrikerId || null;

  const scoreBeforeStatus = await getMatchScore(matchId);
  const legalBallsAfterThis = scoreBeforeStatus.legalBalls + (legalBall ? 1 : 0);
  if (legalBall && legalBallsAfterThis % 6 === 0) [striker, nonStriker] = [nonStriker, striker];

  const projectedWickets = scoreBeforeStatus.wickets + (isWicket ? 1 : 0);
  const isInningsComplete = legalBallsAfterThis >= match.overs_limit * 6 || projectedWickets >= 10;

  // Fetch player names and pre-ball stats for commentary and milestones
  const [strikerPlayer, bowlerPlayer, prevBatStats, prevBowlStats] = await Promise.all([
    get('SELECT name FROM players WHERE id = ?', [match.current_batsman_id]),
    get('SELECT name FROM players WHERE id = ?', [bowlerId]),
    get('SELECT COALESCE(SUM(runs_off_bat), 0) AS runs FROM balls WHERE match_id = ? AND striker_id = ?',
      [matchId, match.current_batsman_id]),
    get('SELECT COALESCE(SUM(CASE WHEN is_wicket=1 THEN 1 ELSE 0 END), 0) AS wickets FROM balls WHERE match_id = ? AND bowler_id = ?',
      [matchId, bowlerId]),
  ]);

  await run('BEGIN');
  try {
    await run(
      `INSERT INTO balls(match_id, ball_number, striker_id, bowler_id, runs_off_bat, extra_type,
        extra_runs, is_wicket, dismissal_text, legal_ball,
        prev_striker_id, prev_non_striker_id, prev_bowler_id,
        next_striker_id, next_non_striker_id, next_bowler_id, client_event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [matchId, ballNumber, match.current_batsman_id, bowlerId, runs, extraType, extraRuns,
       isWicket ? 1 : 0, dismissalText, legalBall,
       match.current_batsman_id, match.non_striker_id, match.current_bowler_id,
       striker, nonStriker, bowlerId, clientEventId]
    );
    await run(
      `UPDATE matches SET current_batsman_id = ?, non_striker_id = ?, current_bowler_id = ?, status = ? WHERE id = ?`,
      [striker, nonStriker, bowlerId, isInningsComplete ? 'COMPLETED' : 'LIVE', matchId]
    );
    await run('COMMIT');
  } catch (e) {
    await run('ROLLBACK');
    throw e;
  }

  const [updated, score] = await Promise.all([
    get('SELECT * FROM matches WHERE id = ?', [matchId]),
    getMatchScore(matchId),
  ]);

  const ballForCommentary = { is_wicket: isWicket ? 1 : 0, runs_off_bat: runs, extra_type: extraType, dismissal_text: dismissalText, ball_number: ballNumber };
  const commentary = generateCommentary(ballForCommentary, strikerPlayer?.name, bowlerPlayer?.name);
  const milestones = detectMilestones(
    prevBatStats?.runs || 0, (prevBatStats?.runs || 0) + runs,
    prevBowlStats?.wickets || 0, (prevBowlStats?.wickets || 0) + (isWicket ? 1 : 0),
    strikerPlayer?.name || 'Batsman', bowlerPlayer?.name || 'Bowler'
  );

  // Audit (fire-and-forget)
  run(
    `INSERT INTO audit_logs(request_id, actor, actor_role, action, entity_type, entity_id, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [requestId || null, actor || 'anonymous', actorRole || 'scorer', 'ball.record', 'ball',
     `${matchId}:${ballNumber}`, JSON.stringify({ matchId, ballNumber, runs, extraType, extraRuns, isWicket })]
  ).catch(() => {});

  return { statusCode: 201, body: { message: 'Ball recorded', match: updated, score, commentary, milestones } };
}

// ─── Health ────────────────────────────────────────────────────────────────────
app.get('/health/live', (_req, res) => res.json({ ok: true, service: 'cricket-mvp', version: '2.0.0' }));
app.get('/health/ready', async (_req, res) => {
  try { await get('SELECT 1 as ok'); res.json({ ok: true }); }
  catch { res.status(503).json({ ok: false }); }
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

// ─── Teams ─────────────────────────────────────────────────────────────────────
app.get('/api/teams', async (_req, res, next) => {
  try {
    const teams = await all('SELECT id, name, created_at FROM teams ORDER BY name ASC');
    res.json(teams);
  } catch (e) { next(e); }
});

app.get('/api/teams/:id', async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    if (!teamId) return apiError(res, 400, 'Invalid team id', 'VALIDATION_ERROR');
    const team = await get('SELECT id, name, created_at FROM teams WHERE id = ?', [teamId]);
    if (!team) return apiError(res, 404, 'Team not found', 'TEAM_NOT_FOUND');

    const [players, matchCount] = await Promise.all([
      all(
        `SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style,
                COALESCE(SUM(b.runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN bw.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets
         FROM team_players tp
         JOIN players p ON p.id = tp.player_id
         LEFT JOIN balls b ON b.striker_id = p.id
         LEFT JOIN balls bw ON bw.bowler_id = p.id AND bw.is_wicket = 1
         WHERE tp.team_id = ?
         GROUP BY p.id ORDER BY runs DESC`,
        [teamId]
      ),
      get(`SELECT COUNT(*) AS c FROM matches WHERE team_a_id = ? OR team_b_id = ?`, [teamId, teamId]),
    ]);

    res.json({ team, players, stats: { matches: matchCount.c || 0 } });
  } catch (e) { next(e); }
});

app.post('/api/teams', requirePermission('manage'), async (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name, 60);
    if (!name) return apiError(res, 400, 'Team name is required', 'VALIDATION_ERROR');
    const result = await run('INSERT INTO teams(name) VALUES (?)', [name]);
    const team = await get('SELECT id, name, created_at FROM teams WHERE id = ?', [result.id]);
    await writeAuditLog(req, 'team', team.id, 'team.create', { name: team.name });
    res.status(201).json(team);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return apiError(res, 400, 'Team name already exists', 'DUPLICATE_NAME');
    next(e);
  }
});

// ─── Players ───────────────────────────────────────────────────────────────────
app.get('/api/players/master', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const offset = (page - 1) * limit;
    const search = sanitizeText(req.query.search || '', 60);
    const roleFilter = sanitizeText(req.query.role || '', 40);

    const conditions = [];
    const params = [];
    if (search) { conditions.push('name LIKE ?'); params.push(`%${search}%`); }
    if (roleFilter) { conditions.push('role = ?'); params.push(roleFilter); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [total, players] = await Promise.all([
      get(`SELECT COUNT(*) AS c FROM players ${where}`, params),
      all(`SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at FROM players ${where} ORDER BY name ASC LIMIT ? OFFSET ?`, [...params, limit, offset]),
    ]);

    res.json({ data: players, page, limit, total: total.c });
  } catch (e) { next(e); }
});

app.get('/api/players/:id/stats', async (req, res, next) => {
  try {
    const playerId = Number(req.params.id);
    if (!playerId) return apiError(res, 400, 'Invalid player id', 'VALIDATION_ERROR');
    const player = await get('SELECT id, name, role, batting_style, bowling_style FROM players WHERE id = ?', [playerId]);
    if (!player) return apiError(res, 404, 'Player not found', 'PLAYER_NOT_FOUND');

    const [batting, bowling, hsRow, fiftiesRow, hundredsRow] = await Promise.all([
      get(
        `SELECT COUNT(DISTINCT match_id) AS matches,
                COALESCE(SUM(runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls,
                COALESCE(SUM(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes
         FROM balls WHERE striker_id = ?`,
        [playerId]
      ),
      get(
        `SELECT COUNT(DISTINCT match_id) AS matches,
                COALESCE(SUM(runs_off_bat + extra_runs), 0) AS runs_conceded,
                COALESCE(SUM(CASE WHEN is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(legal_ball), 0) AS legal_balls,
                COALESCE(SUM(CASE WHEN extra_type = 'wide' THEN 1 ELSE 0 END), 0) AS wides
         FROM balls WHERE bowler_id = ?`,
        [playerId]
      ),
      get(`SELECT COALESCE(MAX(inning_runs), 0) AS high_score FROM (SELECT match_id, SUM(runs_off_bat) AS inning_runs FROM balls WHERE striker_id = ? GROUP BY match_id)`, [playerId]),
      get(`SELECT COUNT(*) AS c FROM (SELECT match_id, SUM(runs_off_bat) AS r FROM balls WHERE striker_id = ? GROUP BY match_id HAVING r >= 50 AND r < 100)`, [playerId]),
      get(`SELECT COUNT(*) AS c FROM (SELECT match_id, SUM(runs_off_bat) AS r FROM balls WHERE striker_id = ? GROUP BY match_id HAVING r >= 100)`, [playerId]),
    ]);

    res.json({
      player,
      batting: {
        matches: batting.matches, runs: batting.runs, balls: batting.balls,
        fours: batting.fours, sixes: batting.sixes, highScore: hsRow.high_score,
        strikeRate: batting.balls > 0 ? Number(((batting.runs * 100) / batting.balls).toFixed(1)) : 0,
        average: batting.matches > 0 ? Number((batting.runs / batting.matches).toFixed(1)) : 0,
        fifties: fiftiesRow.c, hundreds: hundredsRow.c,
      },
      bowling: {
        matches: bowling.matches, wickets: bowling.wickets, runsConceded: bowling.runs_conceded,
        overs: toOvers(bowling.legal_balls), wides: bowling.wides,
        economy: bowling.legal_balls > 0 ? Number(((bowling.runs_conceded * 6) / bowling.legal_balls).toFixed(2)) : 0,
      },
    });
  } catch (e) { next(e); }
});

app.post('/api/players/master', requirePermission('manage'), async (req, res, next) => {
  try {
    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return apiError(res, 400, 'Player name is required', 'VALIDATION_ERROR');
    const result = await run(
      `INSERT INTO players(name, role, batting_style, bowling_style, notes, contact) VALUES (?, ?, ?, ?, ?, ?)`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact]
    );
    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at FROM players WHERE id = ?`,
      [result.id]
    );
    await writeAuditLog(req, 'player', player.id, 'player.create', { name: player.name });
    res.status(201).json(player);
  } catch (e) { next(e); }
});

app.put('/api/players/master/:id', requirePermission('manage'), async (req, res, next) => {
  try {
    const playerId = Number(req.params.id);
    if (!playerId) return apiError(res, 400, 'Invalid player id', 'VALIDATION_ERROR');
    const exists = await get('SELECT id FROM players WHERE id = ?', [playerId]);
    if (!exists) return apiError(res, 404, 'Player not found', 'PLAYER_NOT_FOUND');
    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return apiError(res, 400, 'Player name is required', 'VALIDATION_ERROR');
    await run(
      `UPDATE players SET name = ?, role = ?, batting_style = ?, bowling_style = ?, notes = ?, contact = ? WHERE id = ?`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact, playerId]
    );
    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at FROM players WHERE id = ?`,
      [playerId]
    );
    await writeAuditLog(req, 'player', player.id, 'player.update', { name: player.name });
    res.json(player);
  } catch (e) { next(e); }
});

// Backward-compat: team players list
app.get('/api/players', async (req, res, next) => {
  try {
    const teamId = Number(req.query.teamId || 0);
    if (!teamId) return apiError(res, 400, 'teamId query parameter is required', 'VALIDATION_ERROR');
    const players = await all(
      `SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style, p.notes, p.contact, p.created_at, ? AS team_id
       FROM team_players tp JOIN players p ON p.id = tp.player_id WHERE tp.team_id = ? ORDER BY p.name ASC`,
      [teamId, teamId]
    );
    res.json(players);
  } catch (e) { next(e); }
});

// Backward-compat: create player + assign to team
app.post('/api/players', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.body.teamId);
    if (!teamId) return apiError(res, 400, 'Valid teamId is required', 'VALIDATION_ERROR');
    const team = await get('SELECT id FROM teams WHERE id = ?', [teamId]);
    if (!team) return apiError(res, 400, 'Team not found', 'TEAM_NOT_FOUND');
    const payload = normalizePlayerPayload(req.body);
    if (!payload.name) return apiError(res, 400, 'Player name is required', 'VALIDATION_ERROR');
    const created = await run(
      `INSERT INTO players(name, role, batting_style, bowling_style, notes, contact) VALUES (?, ?, ?, ?, ?, ?)`,
      [payload.name, payload.role, payload.battingStyle, payload.bowlingStyle, payload.notes, payload.contact]
    );
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [teamId, created.id]);
    const player = await get(
      `SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at FROM players WHERE id = ?`,
      [created.id]
    );
    res.status(201).json({ ...player, team_id: teamId });
  } catch (e) { next(e); }
});

app.post('/api/teams/:id/players', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    const playerId = Number(req.body.playerId);
    if (!teamId || !playerId) return apiError(res, 400, 'Valid teamId and playerId are required', 'VALIDATION_ERROR');
    const [team, player] = await Promise.all([
      get('SELECT id FROM teams WHERE id = ?', [teamId]),
      get('SELECT id FROM players WHERE id = ?', [playerId]),
    ]);
    if (!team) return apiError(res, 400, 'Team not found', 'TEAM_NOT_FOUND');
    if (!player) return apiError(res, 400, 'Player not found', 'PLAYER_NOT_FOUND');
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [teamId, playerId]);
    await writeAuditLog(req, 'team_player', `${teamId}:${playerId}`, 'team.assign-player', { teamId, playerId });
    res.status(201).json({ ok: true });
  } catch (e) { next(e); }
});

app.delete('/api/teams/:id/players/:playerId', requirePermission('manage'), async (req, res, next) => {
  try {
    const teamId = Number(req.params.id);
    const playerId = Number(req.params.playerId);
    if (!teamId || !playerId) return apiError(res, 400, 'Invalid team/player id', 'VALIDATION_ERROR');
    await run('DELETE FROM team_players WHERE team_id = ? AND player_id = ?', [teamId, playerId]);
    await writeAuditLog(req, 'team_player', `${teamId}:${playerId}`, 'team.unassign-player', { teamId, playerId });
    res.json({ ok: true, message: 'Player unassigned from team. Master profile kept.' });
  } catch (e) { next(e); }
});

// ─── Matches ───────────────────────────────────────────────────────────────────
app.post('/api/matches', requirePermission('score'), async (req, res, next) => {
  try {
    const teamAId = Number(req.body.teamAId);
    const teamBId = Number(req.body.teamBId);
    const oversLimit = Number(req.body.oversLimit || 20);
    const strikerId = req.body.strikerId ? Number(req.body.strikerId) : null;
    const nonStrikerId = req.body.nonStrikerId ? Number(req.body.nonStrikerId) : null;
    const bowlerId = req.body.bowlerId ? Number(req.body.bowlerId) : null;
    const matchType = ['T20', 'ODI', 'Test', 'Custom'].includes(req.body.matchType) ? req.body.matchType : 'T20';
    const venue = sanitizeText(req.body.venue, 100) || null;
    const tossWinnerId = req.body.tossWinnerId ? Number(req.body.tossWinnerId) : null;
    const tossDecision = ['bat', 'bowl'].includes(req.body.tossDecision) ? req.body.tossDecision : null;
    const description = sanitizeText(req.body.description, 200) || null;

    if (!teamAId || !teamBId || teamAId === teamBId) {
      return apiError(res, 400, 'Select two different teams', 'VALIDATION_ERROR');
    }
    if (!Number.isInteger(oversLimit) || oversLimit < 1 || oversLimit > 100) {
      return apiError(res, 400, 'oversLimit must be an integer between 1 and 100', 'VALIDATION_ERROR');
    }

    const teams = await all('SELECT id FROM teams WHERE id IN (?, ?)', [teamAId, teamBId]);
    if (teams.length !== 2) return apiError(res, 400, 'One or both teams do not exist', 'TEAM_NOT_FOUND');

    if (strikerId && !(await isPlayerInTeam(strikerId, teamAId))) {
      return apiError(res, 400, 'Striker must belong to Team A', 'PLAYER_NOT_IN_TEAM');
    }
    if (nonStrikerId && !(await isPlayerInTeam(nonStrikerId, teamAId))) {
      return apiError(res, 400, 'Non-striker must belong to Team A', 'PLAYER_NOT_IN_TEAM');
    }
    if (bowlerId && !(await isPlayerInTeam(bowlerId, teamBId))) {
      return apiError(res, 400, 'Bowler must belong to Team B', 'PLAYER_NOT_IN_TEAM');
    }

    const result = await run(
      `INSERT INTO matches(team_a_id, team_b_id, overs_limit,
        current_batsman_id, non_striker_id, current_bowler_id,
        opening_striker_id, opening_non_striker_id, opening_bowler_id,
        match_type, venue, toss_winner_id, toss_decision, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [teamAId, teamBId, oversLimit, strikerId, nonStrikerId, bowlerId,
       strikerId, nonStrikerId, bowlerId, matchType, venue, tossWinnerId, tossDecision, description]
    );

    const match = await get('SELECT * FROM matches WHERE id = ?', [result.id]);
    await writeAuditLog(req, 'match', match.id, 'match.create', { teamAId, teamBId, oversLimit, matchType, venue });
    res.status(201).json(match);
  } catch (e) { next(e); }
});

app.get('/api/matches', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;
    const teamIdFilter = req.query.teamId ? Number(req.query.teamId) : null;
    const typeFilter = req.query.type ? String(req.query.type) : null;

    const conditions = [];
    const params = [];
    if (statusFilter) { conditions.push('m.status = ?'); params.push(statusFilter); }
    if (teamIdFilter) { conditions.push('(m.team_a_id = ? OR m.team_b_id = ?)'); params.push(teamIdFilter, teamIdFilter); }
    if (typeFilter) { conditions.push('m.match_type = ?'); params.push(typeFilter); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [totalRow, matches] = await Promise.all([
      get(`SELECT COUNT(*) AS c FROM matches m ${where}`, params),
      all(
        `SELECT m.id, m.status, m.overs_limit, m.match_type, m.venue, m.description, m.created_at,
                ta.name AS team_a_name, tb.name AS team_b_name,
                COALESCE(SUM(b.runs_off_bat + b.extra_runs), 0) AS total_runs,
                COALESCE(SUM(b.is_wicket), 0) AS wickets,
                COALESCE(SUM(b.legal_ball), 0) AS legal_balls
         FROM matches m
         JOIN teams ta ON ta.id = m.team_a_id
         JOIN teams tb ON tb.id = m.team_b_id
         LEFT JOIN balls b ON b.match_id = m.id
         ${where}
         GROUP BY m.id ORDER BY m.id DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);

    const data = matches.map((m) => ({
      ...m,
      score: { total: m.total_runs, wickets: m.wickets, legalBalls: m.legal_balls, overs: toOvers(m.legal_balls) },
    }));
    res.json({ data, page, limit, total: totalRow.c });
  } catch (e) { next(e); }
});

app.get('/api/matches/:id', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');

    const match = await get(
      `SELECT m.*, ta.name AS team_a_name, tb.name AS team_b_name
       FROM matches m JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id WHERE m.id = ?`,
      [matchId]
    );
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');

    const [score, striker, nonStriker, currentBowler, teamAPlayers, teamBPlayers, balls] = await Promise.all([
      getMatchScore(matchId),
      getBatsmanStats(matchId, match.current_batsman_id),
      getBatsmanStats(matchId, match.non_striker_id),
      getBowlerStats(matchId, match.current_bowler_id),
      all(`SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style FROM team_players tp JOIN players p ON p.id = tp.player_id WHERE tp.team_id = ? ORDER BY p.name`, [match.team_a_id]),
      all(`SELECT p.id, p.name, p.role, p.batting_style, p.bowling_style FROM team_players tp JOIN players p ON p.id = tp.player_id WHERE tp.team_id = ? ORDER BY p.name`, [match.team_b_id]),
      all(
        `SELECT b.*, p.name AS striker_name, bw.name AS bowler_name FROM balls b
         LEFT JOIN players p ON p.id = b.striker_id LEFT JOIN players bw ON bw.id = b.bowler_id
         WHERE b.match_id = ? ORDER BY b.ball_number DESC LIMIT 30`,
        [matchId]
      ),
    ]);

    res.json({
      match, score,
      currentBatsmen: { striker, nonStriker },
      currentBowler,
      teams: { battingPlayers: teamAPlayers, bowlingPlayers: teamBPlayers },
      recentBalls: balls,
    });
  } catch (e) { next(e); }
});

app.get('/api/matches/:id/scorecard', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');

    const match = await get(
      `SELECT m.*, ta.name AS team_a_name, tb.name AS team_b_name, tw.name AS toss_winner_name
       FROM matches m
       JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id
       LEFT JOIN players tw ON tw.id = m.toss_winner_id
       WHERE m.id = ?`,
      [matchId]
    );
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');

    const allBalls = await all(
      `SELECT b.*, p.name AS striker_name, bw.name AS bowler_name FROM balls b
       LEFT JOIN players p ON p.id = b.striker_id LEFT JOIN players bw ON bw.id = b.bowler_id
       WHERE b.match_id = ? ORDER BY b.ball_number ASC`,
      [matchId]
    );

    // Batting card
    const batsmenMap = new Map();
    for (const ball of allBalls) {
      if (!ball.striker_id) continue;
      if (!batsmenMap.has(ball.striker_id)) {
        batsmenMap.set(ball.striker_id, { id: ball.striker_id, name: ball.striker_name, runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null });
      }
      const b = batsmenMap.get(ball.striker_id);
      b.runs += ball.runs_off_bat;
      if (ball.legal_ball) b.balls++;
      if (ball.runs_off_bat === 4) b.fours++;
      if (ball.runs_off_bat === 6) b.sixes++;
      if (ball.is_wicket) b.dismissal = ball.dismissal_text || 'out';
    }
    const batting = Array.from(batsmenMap.values()).map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
      isNotOut: !b.dismissal,
    }));

    // Bowling card
    const bowlersMap = new Map();
    for (const ball of allBalls) {
      if (!ball.bowler_id) continue;
      if (!bowlersMap.has(ball.bowler_id)) {
        bowlersMap.set(ball.bowler_id, { id: ball.bowler_id, name: ball.bowler_name, legalBalls: 0, runsConceded: 0, wickets: 0, wides: 0, noBalls: 0 });
      }
      const bw = bowlersMap.get(ball.bowler_id);
      bw.runsConceded += ball.runs_off_bat + ball.extra_runs;
      if (ball.legal_ball) bw.legalBalls++;
      if (ball.is_wicket) bw.wickets++;
      if (ball.extra_type === 'wide') bw.wides++;
      if (ball.extra_type === 'no-ball') bw.noBalls++;
    }
    const bowling = Array.from(bowlersMap.values()).map((bw) => ({
      ...bw, overs: toOvers(bw.legalBalls),
      economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
    }));

    // Extras
    const extras = allBalls.reduce(
      (acc, b) => { acc.total += b.extra_runs; if (b.extra_type === 'wide') acc.wides += b.extra_runs; if (b.extra_type === 'no-ball') acc.noBalls += b.extra_runs; return acc; },
      { total: 0, wides: 0, noBalls: 0 }
    );

    const totalRuns = allBalls.reduce((s, b) => s + b.runs_off_bat + b.extra_runs, 0);
    const totalWickets = allBalls.filter((b) => b.is_wicket).length;
    const totalLegal = allBalls.filter((b) => b.legal_ball).length;

    // Fall of wickets
    let runsSoFar = 0; let wktCount = 0;
    const fallOfWickets = [];
    for (const ball of allBalls) {
      runsSoFar += ball.runs_off_bat + ball.extra_runs;
      if (ball.is_wicket) {
        wktCount++;
        const legalUpToHere = allBalls.filter((b2) => b2.ball_number <= ball.ball_number && b2.legal_ball).length;
        fallOfWickets.push({ wicket: wktCount, runs: runsSoFar, over: toOvers(legalUpToHere), batter: ball.striker_name });
      }
    }

    const toss = match.toss_winner_name
      ? `${match.toss_winner_name} won toss, elected to ${match.toss_decision === 'bat' ? 'bat' : 'bowl'}`
      : null;

    res.json({
      match: { id: match.id, type: match.match_type, venue: match.venue, toss, status: match.status, description: match.description, teamA: match.team_a_name, teamB: match.team_b_name },
      batting, bowling, fallOfWickets, extras,
      total: { runs: totalRuns, wickets: totalWickets, overs: toOvers(totalLegal) },
    });
  } catch (e) { next(e); }
});

app.get('/api/matches/:id/overs', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const match = await get('SELECT id FROM matches WHERE id = ?', [matchId]);
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');

    const balls = await all(
      `SELECT b.*, p.name AS striker_name, bw.name AS bowler_name FROM balls b
       LEFT JOIN players p ON p.id = b.striker_id LEFT JOIN players bw ON bw.id = b.bowler_id
       WHERE b.match_id = ? ORDER BY b.ball_number ASC`,
      [matchId]
    );

    const overMap = new Map();
    let legalCount = 0;
    for (const ball of balls) {
      if (ball.legal_ball) legalCount++;
      const overNum = Math.max(1, Math.ceil(legalCount / 6) || (ball.legal_ball ? 1 : Math.floor(legalCount / 6) + 1));
      if (!overMap.has(overNum)) {
        overMap.set(overNum, { over: overNum, runs: 0, wickets: 0, extras: 0, bowler: ball.bowler_name, balls: [] });
      }
      const ov = overMap.get(overNum);
      ov.runs += ball.runs_off_bat + ball.extra_runs;
      if (ball.is_wicket) ov.wickets++;
      if (ball.extra_runs) ov.extras += ball.extra_runs;
      let label;
      if (ball.is_wicket) label = 'W';
      else if (ball.extra_type === 'wide') label = 'Wd';
      else if (ball.extra_type === 'no-ball') label = 'NB';
      else if (ball.runs_off_bat === 0) label = '·';
      else label = String(ball.runs_off_bat);
      ov.balls.push(label);
    }

    res.json(Array.from(overMap.values()));
  } catch (e) { next(e); }
});

// ─── PATCH match (lineup / venue / meta) ──────────────────────────────────────
app.patch('/api/matches/:id', requirePermission('score'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');

    const updates = {};
    const params = [];
    const setClauses = [];

    // Lineup fields
    if (req.body.strikerId !== undefined) {
      const sid = Number(req.body.strikerId) || null;
      if (sid) {
        const p = await get('SELECT id FROM players WHERE id = ?', [sid]);
        if (!p) return apiError(res, 400, 'Striker player not found', 'PLAYER_NOT_FOUND');
      }
      setClauses.push('current_batsman_id = ?'); params.push(sid);
      setClauses.push('opening_striker_id = COALESCE(opening_striker_id, ?)'); params.push(sid);
    }
    if (req.body.nonStrikerId !== undefined) {
      const nsid = Number(req.body.nonStrikerId) || null;
      if (nsid) {
        const p = await get('SELECT id FROM players WHERE id = ?', [nsid]);
        if (!p) return apiError(res, 400, 'Non-striker player not found', 'PLAYER_NOT_FOUND');
      }
      setClauses.push('non_striker_id = ?'); params.push(nsid);
      setClauses.push('opening_non_striker_id = COALESCE(opening_non_striker_id, ?)'); params.push(nsid);
    }
    if (req.body.bowlerId !== undefined) {
      const bid = Number(req.body.bowlerId) || null;
      if (bid) {
        const p = await get('SELECT id FROM players WHERE id = ?', [bid]);
        if (!p) return apiError(res, 400, 'Bowler player not found', 'PLAYER_NOT_FOUND');
      }
      setClauses.push('current_bowler_id = ?'); params.push(bid);
      setClauses.push('opening_bowler_id = COALESCE(opening_bowler_id, ?)'); params.push(bid);
    }
    // Meta fields
    if (req.body.venue !== undefined) { setClauses.push('venue = ?'); params.push(sanitizeText(req.body.venue, 100) || null); }
    if (req.body.description !== undefined) { setClauses.push('description = ?'); params.push(sanitizeText(req.body.description, 200) || null); }
    if (req.body.matchType !== undefined) {
      const mt = ['T20', 'ODI', 'Test', 'Custom'].includes(req.body.matchType) ? req.body.matchType : null;
      if (!mt) return apiError(res, 400, 'Invalid matchType', 'VALIDATION_ERROR');
      setClauses.push('match_type = ?'); params.push(mt);
    }
    if (req.body.tossDecision !== undefined) {
      const td = ['bat', 'bowl'].includes(req.body.tossDecision) ? req.body.tossDecision : null;
      setClauses.push('toss_decision = ?'); params.push(td);
    }
    if (req.body.tossWinnerId !== undefined) {
      const twid = Number(req.body.tossWinnerId) || null;
      setClauses.push('toss_winner_id = ?'); params.push(twid);
    }

    if (!setClauses.length) return apiError(res, 400, 'No fields to update', 'VALIDATION_ERROR');

    params.push(matchId);
    await run(`UPDATE matches SET ${setClauses.join(', ')} WHERE id = ?`, params);
    const updated = await get(
      `SELECT m.*, ta.name AS team_a_name, tb.name AS team_b_name
       FROM matches m JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id WHERE m.id = ?`,
      [matchId]
    );
    await writeAuditLog(req, 'match', matchId, 'match.update', req.body);
    res.json(updated);
  } catch (e) { next(e); }
});

// ─── Ball timeline (paginated ball feed with commentary) ───────────────────────
app.get('/api/matches/:id/timeline', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const match = await get('SELECT id FROM matches WHERE id = ?', [matchId]);
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');

    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const offset = (page - 1) * limit;

    const [totalRow, balls] = await Promise.all([
      get('SELECT COUNT(*) AS c FROM balls WHERE match_id = ?', [matchId]),
      all(
        `SELECT b.id, b.ball_number, b.runs_off_bat, b.extra_type, b.extra_runs,
                b.is_wicket, b.dismissal_text, b.legal_ball, b.commentary,
                b.over_number, b.ball_in_over, b.innings,
                p.name AS striker_name, bw.name AS bowler_name
         FROM balls b
         LEFT JOIN players p ON p.id = b.striker_id
         LEFT JOIN players bw ON bw.id = b.bowler_id
         WHERE b.match_id = ?
         ORDER BY b.ball_number DESC
         LIMIT ? OFFSET ?`,
        [matchId, limit, offset]
      ),
    ]);

    res.json({ data: balls, page, limit, total: totalRow.c, pages: Math.ceil(totalRow.c / limit) });
  } catch (e) { next(e); }
});

// ─── Career stats ──────────────────────────────────────────────────────────────
app.get('/api/players/:id/career', async (req, res, next) => {
  try {
    const playerId = Number(req.params.id);
    if (!playerId) return apiError(res, 400, 'Invalid player id', 'VALIDATION_ERROR');
    const player = await get(
      'SELECT id, name, role, batting_style, bowling_style, notes, contact, created_at FROM players WHERE id = ?',
      [playerId]
    );
    if (!player) return apiError(res, 404, 'Player not found', 'PLAYER_NOT_FOUND');

    const [batting, bowling, hsRow, fiftiesRow, hundredsRow, recentMatches] = await Promise.all([
      get(
        `SELECT COUNT(DISTINCT match_id) AS matches,
                COALESCE(SUM(runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls,
                COALESCE(SUM(CASE WHEN runs_off_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN runs_off_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes
         FROM balls WHERE striker_id = ?`, [playerId]
      ),
      get(
        `SELECT COUNT(DISTINCT match_id) AS matches,
                COALESCE(SUM(runs_off_bat + extra_runs), 0) AS runs_conceded,
                COALESCE(SUM(CASE WHEN is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(legal_ball), 0) AS legal_balls,
                COALESCE(SUM(CASE WHEN extra_type = 'wide' THEN 1 ELSE 0 END), 0) AS wides
         FROM balls WHERE bowler_id = ?`, [playerId]
      ),
      get(
        `SELECT COALESCE(MAX(r), 0) AS hs FROM (SELECT SUM(runs_off_bat) AS r FROM balls WHERE striker_id = ? GROUP BY match_id)`,
        [playerId]
      ),
      get(
        `SELECT COUNT(*) AS c FROM (SELECT SUM(runs_off_bat) AS r FROM balls WHERE striker_id = ? GROUP BY match_id HAVING r >= 50 AND r < 100)`,
        [playerId]
      ),
      get(
        `SELECT COUNT(*) AS c FROM (SELECT SUM(runs_off_bat) AS r FROM balls WHERE striker_id = ? GROUP BY match_id HAVING r >= 100)`,
        [playerId]
      ),
      all(
        `SELECT m.id AS match_id, m.created_at, m.status, ta.name AS team_a, tb.name AS team_b,
                COALESCE(SUM(b.runs_off_bat), 0) AS bat_runs,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS bat_balls,
                COALESCE(SUM(CASE WHEN bw.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets_taken
         FROM matches m
         JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id
         LEFT JOIN balls b ON b.match_id = m.id AND b.striker_id = ?
         LEFT JOIN balls bw ON bw.match_id = m.id AND bw.bowler_id = ? AND bw.is_wicket = 1
         WHERE m.id IN (SELECT DISTINCT match_id FROM balls WHERE striker_id = ? OR bowler_id = ?)
         GROUP BY m.id ORDER BY m.id DESC LIMIT 10`,
        [playerId, playerId, playerId, playerId]
      ),
    ]);

    res.json({
      player,
      batting: {
        matches: batting.matches, runs: batting.runs, balls: batting.balls,
        fours: batting.fours, sixes: batting.sixes, highScore: hsRow.hs,
        strikeRate: batting.balls > 0 ? Number(((batting.runs * 100) / batting.balls).toFixed(1)) : 0,
        average: batting.matches > 0 ? Number((batting.runs / batting.matches).toFixed(1)) : 0,
        fifties: fiftiesRow.c, hundreds: hundredsRow.c,
      },
      bowling: {
        matches: bowling.matches, wickets: bowling.wickets, runsConceded: bowling.runs_conceded,
        overs: toOvers(bowling.legal_balls), wides: bowling.wides,
        economy: bowling.legal_balls > 0 ? Number(((bowling.runs_conceded * 6) / bowling.legal_balls).toFixed(2)) : 0,
        average: bowling.wickets > 0 ? Number((bowling.runs_conceded / bowling.wickets).toFixed(1)) : 0,
      },
      recentMatches: recentMatches.map((m) => ({
        matchId: m.match_id, date: m.created_at, status: m.status,
        opponent: m.team_a, vs: m.team_b,
        batRuns: m.bat_runs, batBalls: m.bat_balls, wicketsTaken: m.wickets_taken,
      })),
    });
  } catch (e) { next(e); }
});

// ─── Cross-entity search ───────────────────────────────────────────────────────
app.get('/api/search', async (req, res, next) => {
  try {
    const q = sanitizeText(req.query.q || '', 80);
    if (!q || q.length < 2) return apiError(res, 400, 'Search query must be at least 2 characters', 'VALIDATION_ERROR');
    const like = `%${q}%`;

    const [players, teams, matches] = await Promise.all([
      all(
        `SELECT id, name, role, batting_style, bowling_style FROM players
         WHERE name LIKE ? ORDER BY name ASC LIMIT 10`, [like]
      ),
      all(`SELECT id, name FROM teams WHERE name LIKE ? ORDER BY name ASC LIMIT 10`, [like]),
      all(
        `SELECT m.id, m.status, m.match_type, ta.name AS team_a_name, tb.name AS team_b_name
         FROM matches m JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id
         WHERE ta.name LIKE ? OR tb.name LIKE ? ORDER BY m.id DESC LIMIT 10`,
        [like, like]
      ),
    ]);

    res.json({ query: q, players, teams, matches });
  } catch (e) { next(e); }
});

// ─── Ball recording ────────────────────────────────────────────────────────────
app.post('/api/matches/:id/balls', requirePermission('score'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const result = await recordBallDirect(matchId, req.body, req.actor, req.actorRole, req.requestId);
    res.status(result.statusCode).json(result.body);
  } catch (e) { next(e); }
});

app.post('/api/matches/:id/balls/undo', requirePermission('score'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!match) return apiError(res, 404, 'Match not found', 'MATCH_NOT_FOUND');
    const lastBall = await get('SELECT * FROM balls WHERE match_id = ? ORDER BY ball_number DESC LIMIT 1', [matchId]);
    if (!lastBall) return apiError(res, 400, 'No balls to undo', 'NO_BALLS');

    await run('BEGIN');
    try {
      await run('DELETE FROM balls WHERE id = ?', [lastBall.id]);
      const scoreAfterUndo = await getMatchScore(matchId);
      const status = scoreAfterUndo.legalBalls >= match.overs_limit * 6 || scoreAfterUndo.wickets >= 10 ? 'COMPLETED' : 'LIVE';
      await run(
        `UPDATE matches SET current_batsman_id = ?, non_striker_id = ?, current_bowler_id = ?, status = ? WHERE id = ?`,
        [lastBall.prev_striker_id, lastBall.prev_non_striker_id, lastBall.prev_bowler_id, status, matchId]
      );
      await run('COMMIT');
    } catch (e) { await run('ROLLBACK'); throw e; }

    const [updated, scoreAfterUndo] = await Promise.all([
      get('SELECT * FROM matches WHERE id = ?', [matchId]),
      getMatchScore(matchId),
    ]);
    await writeAuditLog(req, 'ball', `${matchId}:${lastBall.ball_number}`, 'ball.undo', { matchId, ballNumber: lastBall.ball_number });
    res.json({ message: 'Last ball undone', match: updated, score: scoreAfterUndo });
  } catch (e) { next(e); }
});

// ─── Sync — uses recordBallDirect, no localhost HTTP calls ─────────────────────
app.post('/api/matches/:id/sync', requirePermission('sync'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    const events = Array.isArray(req.body.events) ? req.body.events.slice(0, 200) : [];
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    if (!events.length) return apiError(res, 400, 'events array is required', 'VALIDATION_ERROR');

    const results = [];
    for (const event of events) {
      const eventId = sanitizeText(event.clientEventId, 80);
      const type = sanitizeText(event.type || 'ball.record', 40) || 'ball.record';
      if (!eventId) { results.push({ clientEventId: '', ok: false, error: 'clientEventId is required' }); continue; }

      const existing = await get(
        'SELECT status, response_json, error_text FROM sync_events WHERE match_id = ? AND client_event_id = ?',
        [matchId, eventId]
      );
      if (existing) {
        results.push({ clientEventId: eventId, ok: existing.status === 'applied', duplicate: true, error: existing.error_text || null });
        continue;
      }

      try {
        let responseBody = null;
        if (type === 'ball.record') {
          responseBody = await recordBallDirect(matchId, { ...event.payload, clientEventId: eventId }, req.actor, req.actorRole, req.requestId);
        }
        if (!responseBody || responseBody.statusCode >= 400) {
          throw new Error(responseBody?.body?.error || 'sync apply failed');
        }
        await run(
          `INSERT INTO sync_events(match_id, client_event_id, event_type, status, request_json, response_json, actor) VALUES (?, ?, ?, 'applied', ?, ?, ?)`,
          [matchId, eventId, type, JSON.stringify(event || {}), JSON.stringify(responseBody.body || {}), req.actor || 'anonymous']
        );
        results.push({ clientEventId: eventId, ok: true, status: 'applied' });
      } catch (err) {
        await run(
          `INSERT INTO sync_events(match_id, client_event_id, event_type, status, request_json, error_text, actor) VALUES (?, ?, ?, 'failed', ?, ?, ?)`,
          [matchId, eventId, type, JSON.stringify(event || {}), String(err.message || err), req.actor || 'anonymous']
        );
        results.push({ clientEventId: eventId, ok: false, error: String(err.message || err) });
      }
    }

    await writeAuditLog(req, 'sync', String(matchId), 'match.sync', { events: events.length, applied: results.filter((r) => r.ok).length });
    res.json({ ok: true, results });
  } catch (e) { next(e); }
});

app.get('/api/matches/:id/recovery', requirePermission('sync'), async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return apiError(res, 400, 'Invalid match id', 'VALIDATION_ERROR');
    const [lastBall, failed, score] = await Promise.all([
      get('SELECT ball_number, created_at, striker_id, bowler_id FROM balls WHERE match_id = ? ORDER BY ball_number DESC LIMIT 1', [matchId]),
      all(`SELECT client_event_id, error_text, created_at FROM sync_events WHERE match_id = ? AND status = 'failed' ORDER BY id DESC LIMIT 10`, [matchId]),
      getMatchScore(matchId),
    ]);
    res.json({
      matchId, score, checkpoint: lastBall || null, failedSyncEvents: failed,
      suggestedAction: failed.length ? 'Retry failed events from local outbox' : 'No failed sync events',
    });
  } catch (e) { next(e); }
});

// ─── Analytics ────────────────────────────────────────────────────────────────
app.get('/api/analytics', async (_req, res, next) => {
  try {
    const [teamTotals, playerBatting, recentMatches, scoringPressure, wicketPhases] = await Promise.all([
      all(
        `SELECT t.id AS team_id, t.name, COALESCE(COUNT(m.id), 0) AS total_matches
         FROM teams t LEFT JOIN matches m ON m.team_a_id = t.id OR m.team_b_id = t.id
         GROUP BY t.id, t.name ORDER BY total_matches DESC, t.name ASC`
      ),
      all(
        `SELECT p.id AS player_id, p.name, p.role,
                COALESCE(SUM(b.runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls,
                COALESCE(SUM(CASE WHEN b.runs_off_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN b.runs_off_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes
         FROM players p LEFT JOIN balls b ON b.striker_id = p.id
         GROUP BY p.id, p.name HAVING runs > 0 OR balls > 0
         ORDER BY runs DESC, balls ASC, p.name ASC`
      ),
      all(
        `SELECT m.id, m.status, m.created_at, m.overs_limit, m.match_type, m.venue,
                ta.name AS team_a_name, tb.name AS team_b_name,
                COALESCE(SUM(b.runs_off_bat + b.extra_runs), 0) AS total_runs,
                COALESCE(SUM(CASE WHEN b.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS legal_balls
         FROM matches m JOIN teams ta ON ta.id = m.team_a_id JOIN teams tb ON tb.id = m.team_b_id
         LEFT JOIN balls b ON b.match_id = m.id GROUP BY m.id ORDER BY m.id DESC LIMIT 10`
      ),
      all(
        `SELECT m.id AS match_id,
                ROUND((COALESCE(SUM(b.runs_off_bat + b.extra_runs), 0) * 6.0) / NULLIF(COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0), 0), 2) AS run_rate
         FROM matches m LEFT JOIN balls b ON b.match_id = m.id GROUP BY m.id ORDER BY m.id DESC LIMIT 10`
      ),
      all(
        `SELECT m.id AS match_id, COALESCE(SUM(CASE WHEN b.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets
         FROM matches m LEFT JOIN balls b ON b.match_id = m.id GROUP BY m.id ORDER BY m.id DESC LIMIT 10`
      ),
    ]);

    const playerWithSR = playerBatting.map((p) => ({
      ...p,
      strikeRate: p.balls > 0 ? Number(((p.runs * 100) / p.balls).toFixed(2)) : null,
    }));
    const recent = recentMatches.map((m) => ({
      ...m, overs: toOvers(m.legal_balls),
      summary: `${m.team_a_name} vs ${m.team_b_name} · ${m.total_runs}/${m.wickets} in ${toOvers(m.legal_balls)} overs`,
    }));

    res.json({
      teamTotals, playerBatting: playerWithSR, recentMatches: recent,
      widgets: { runRateByMatch: scoringPressure, wicketsByMatch: wicketPhases },
    });
  } catch (e) { next(e); }
});

// ─── Leaderboard ──────────────────────────────────────────────────────────────
app.get('/api/leaderboard', async (_req, res, next) => {
  try {
    const [topScorers, topWicketTakers, bestStrikeRates] = await Promise.all([
      all(
        `SELECT p.id, p.name, t.name AS team,
                COALESCE(SUM(b.runs_off_bat), 0) AS runs,
                COUNT(DISTINCT b.match_id) AS matches,
                COALESCE(SUM(CASE WHEN b.runs_off_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes,
                COALESCE(SUM(CASE WHEN b.runs_off_bat = 4 THEN 1 ELSE 0 END), 0) AS fours
         FROM players p
         JOIN team_players tp ON tp.player_id = p.id
         JOIN teams t ON t.id = tp.team_id
         LEFT JOIN balls b ON b.striker_id = p.id
         GROUP BY p.id, t.id HAVING runs > 0 ORDER BY runs DESC LIMIT 10`
      ),
      all(
        `SELECT p.id, p.name, t.name AS team,
                COALESCE(SUM(CASE WHEN b.is_wicket = 1 THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(b.runs_off_bat + b.extra_runs), 0) AS runs_conceded,
                COALESCE(SUM(b.legal_ball), 0) AS legal_balls
         FROM players p
         JOIN team_players tp ON tp.player_id = p.id
         JOIN teams t ON t.id = tp.team_id
         LEFT JOIN balls b ON b.bowler_id = p.id
         GROUP BY p.id, t.id HAVING wickets > 0 ORDER BY wickets DESC LIMIT 10`
      ),
      all(
        `SELECT p.id, p.name, t.name AS team,
                COALESCE(SUM(b.runs_off_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN b.legal_ball = 1 THEN 1 ELSE 0 END), 0) AS balls
         FROM players p
         JOIN team_players tp ON tp.player_id = p.id
         JOIN teams t ON t.id = tp.team_id
         LEFT JOIN balls b ON b.striker_id = p.id
         GROUP BY p.id, t.id HAVING balls >= 10
         ORDER BY (runs * 100.0 / balls) DESC LIMIT 10`
      ),
    ]);

    res.json({
      topScorers,
      topWicketTakers: topWicketTakers.map((p) => ({
        ...p,
        economy: p.legal_balls > 0 ? Number(((p.runs_conceded * 6) / p.legal_balls).toFixed(2)) : 0,
      })),
      bestStrikeRates: bestStrikeRates.map((p) => ({
        ...p,
        strikeRate: p.balls > 0 ? Number(((p.runs * 100) / p.balls).toFixed(1)) : 0,
      })),
    });
  } catch (e) { next(e); }
});

// ─── Audit + Metrics ──────────────────────────────────────────────────────────
app.get('/api/audit-logs', requirePermission('governance'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 100)));
    const offset = (page - 1) * limit;
    const [total, rows] = await Promise.all([
      get('SELECT COUNT(*) AS c FROM audit_logs'),
      all(
        `SELECT id, request_id, actor, actor_role, action, entity_type, entity_id, payload_json, created_at
         FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?`,
        [limit, offset]
      ),
    ]);
    res.json({
      data: rows.map((r) => ({ ...r, payload: r.payload_json ? JSON.parse(r.payload_json) : null })),
      page, limit, total: total.c,
    });
  } catch (e) { next(e); }
});

app.get('/api/metrics', async (_req, res, next) => {
  try {
    const [teams, players, matches, balls, live] = await Promise.all([
      get('SELECT COUNT(*) AS v FROM teams'),
      get('SELECT COUNT(*) AS v FROM players'),
      get('SELECT COUNT(*) AS v FROM matches'),
      get('SELECT COUNT(*) AS v FROM balls'),
      get("SELECT COUNT(*) AS v FROM matches WHERE status = 'LIVE'"),
    ]);
    res.json({ teams: teams.v, players: players.v, matches: matches.v, balls: balls.v, liveMatches: live.v });
  } catch (e) { next(e); }
});

// ─── SPA fallback ─────────────────────────────────────────────────────────────
app.get('/{*any}', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error('[ERROR]', err.message || err);
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
});

initDb()
  .then(() => app.listen(PORT, () => console.log(`Cricket MVP v2.0 running at http://localhost:${PORT}`)))
  .catch((err) => { console.error('Failed to initialize database', err); process.exit(1); });
