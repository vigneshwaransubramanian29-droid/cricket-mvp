const path = require('path');
const express = require('express');
const { initDb, run, get, all } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

function toOvers(legalBalls) {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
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

app.get('/api/teams', async (req, res, next) => {
  try {
    const teams = await all('SELECT id, name, created_at FROM teams ORDER BY name ASC');
    res.json(teams);
  } catch (e) {
    next(e);
  }
});

app.post('/api/teams', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return badRequest(res, 'Team name is required');

    const result = await run('INSERT INTO teams(name) VALUES (?)', [name]);
    const team = await get('SELECT id, name, created_at FROM teams WHERE id = ?', [result.id]);
    res.status(201).json(team);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return badRequest(res, 'Team already exists');
    next(e);
  }
});

app.get('/api/players', async (req, res, next) => {
  try {
    const teamId = Number(req.query.teamId || 0);
    if (!teamId) return badRequest(res, 'teamId query parameter is required');

    const players = await all(
      'SELECT id, team_id, name, created_at FROM players WHERE team_id = ? ORDER BY name ASC',
      [teamId]
    );
    res.json(players);
  } catch (e) {
    next(e);
  }
});

app.post('/api/players', async (req, res, next) => {
  try {
    const teamId = Number(req.body.teamId);
    const name = String(req.body.name || '').trim();

    if (!teamId) return badRequest(res, 'Valid teamId is required');
    if (!name) return badRequest(res, 'Player name is required');

    const team = await get('SELECT id FROM teams WHERE id = ?', [teamId]);
    if (!team) return badRequest(res, 'Team not found');

    const result = await run('INSERT INTO players(team_id, name) VALUES (?, ?)', [teamId, name]);
    const player = await get('SELECT id, team_id, name, created_at FROM players WHERE id = ?', [result.id]);
    res.status(201).json(player);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return badRequest(res, 'Player already exists in this team');
    next(e);
  }
});

app.post('/api/matches', async (req, res, next) => {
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

    const result = await run(
      `INSERT INTO matches(team_a_id, team_b_id, overs_limit, current_batsman_id, non_striker_id, current_bowler_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [teamAId, teamBId, oversLimit, strikerId, nonStrikerId, bowlerId]
    );

    const match = await get('SELECT * FROM matches WHERE id = ?', [result.id]);
    res.status(201).json(match);
  } catch (e) {
    next(e);
  }
});

app.get('/api/matches', async (req, res, next) => {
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

    const balls = await all(
      `SELECT b.*, p.name AS striker_name, bw.name AS bowler_name
       FROM balls b
       LEFT JOIN players p ON p.id = b.striker_id
       LEFT JOIN players bw ON bw.id = b.bowler_id
       WHERE b.match_id = ?
       ORDER BY b.ball_number DESC
       LIMIT 30`,
      [matchId]
    );

    res.json({
      match,
      score,
      currentBatsmen: { striker, nonStriker },
      recentBalls: balls,
    });
  } catch (e) {
    next(e);
  }
});

app.post('/api/matches/:id/balls', async (req, res, next) => {
  try {
    const matchId = Number(req.params.id);
    if (!matchId) return badRequest(res, 'Invalid match id');

    const match = await get('SELECT * FROM matches WHERE id = ?', [matchId]);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const runs = Number(req.body.runs ?? 0);
    const isWicket = Boolean(req.body.isWicket);
    const extraType = req.body.extraType ? String(req.body.extraType) : null;
    const extraRuns = Number(req.body.extraRuns ?? 0);
    const dismissalText = String(req.body.dismissalText || '').trim() || null;
    const nextStrikerId = req.body.nextStrikerId ? Number(req.body.nextStrikerId) : null;
    const bowlerId = req.body.bowlerId ? Number(req.body.bowlerId) : match.current_bowler_id;

    if (!Number.isInteger(runs) || runs < 0 || runs > 6) {
      return badRequest(res, 'runs must be an integer between 0 and 6');
    }
    if (!Number.isInteger(extraRuns) || extraRuns < 0 || extraRuns > 5) {
      return badRequest(res, 'extraRuns must be an integer between 0 and 5');
    }
    if (extraType && !['wide', 'no-ball'].includes(extraType)) {
      return badRequest(res, "extraType must be 'wide', 'no-ball', or empty");
    }

    const legalBall = extraType ? 0 : 1;
    const lastBall = await get('SELECT COALESCE(MAX(ball_number), 0) AS maxBall FROM balls WHERE match_id = ?', [
      matchId,
    ]);
    const ballNumber = lastBall.maxBall + 1;

    await run(
      `INSERT INTO balls(match_id, ball_number, striker_id, bowler_id, runs_off_bat, extra_type, extra_runs, is_wicket, dismissal_text, legal_ball)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ]
    );

    let striker = match.current_batsman_id;
    let nonStriker = match.non_striker_id;

    const totalRunsThisBall = runs + extraRuns;
    if (totalRunsThisBall % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (isWicket) {
      if (nextStrikerId) {
        striker = nextStrikerId;
      } else {
        striker = null;
      }
    }

    const score = await getMatchScore(matchId);
    if (legalBall && score.legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    const isInningsComplete = score.legalBalls >= match.overs_limit * 6 || score.wickets >= 10;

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
    res.status(201).json({ message: 'Ball recorded', match: updated, score });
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
