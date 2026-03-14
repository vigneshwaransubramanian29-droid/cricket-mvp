const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data.sqlite');
const db = new sqlite3.Database(dbPath);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

async function ensureColumn(table, column, ddl) {
  const columns = await all(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    await run(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

/**
 * Run an async function inside a SQLite BEGIN IMMEDIATE / COMMIT transaction.
 * Rolls back automatically on error and re-throws.
 */
async function transaction(fn) {
  await run('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    await run('COMMIT');
    return result;
  } catch (e) {
    try { await run('ROLLBACK'); } catch {}
    throw e;
  }
}

async function initDb() {
  await run('PRAGMA foreign_keys = ON');

  await run(`CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await run(`CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT,
    batting_style TEXT,
    bowling_style TEXT,
    notes TEXT,
    contact TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await ensureColumn('players', 'role', 'role TEXT');
  await ensureColumn('players', 'batting_style', 'batting_style TEXT');
  await ensureColumn('players', 'bowling_style', 'bowling_style TEXT');
  await ensureColumn('players', 'notes', 'notes TEXT');
  await ensureColumn('players', 'contact', 'contact TEXT');

  // Backward-compatibility: legacy schema may still have team_id.
  const playerColumns = await all('PRAGMA table_info(players)');
  const hasTeamId = playerColumns.some((c) => c.name === 'team_id');

  await run(`CREATE TABLE IF NOT EXISTS team_players (
    team_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (team_id, player_id),
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
  )`);

  if (hasTeamId) {
    await run(
      `INSERT OR IGNORE INTO team_players(team_id, player_id)
       SELECT team_id, id FROM players
       WHERE team_id IS NOT NULL`
    );
  }

  await run(`CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_a_id INTEGER NOT NULL,
    team_b_id INTEGER NOT NULL,
    overs_limit INTEGER NOT NULL DEFAULT 20,
    innings INTEGER NOT NULL DEFAULT 1,
    current_batsman_id INTEGER,
    non_striker_id INTEGER,
    current_bowler_id INTEGER,
    opening_striker_id INTEGER,
    opening_non_striker_id INTEGER,
    opening_bowler_id INTEGER,
    status TEXT NOT NULL DEFAULT 'LIVE',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (team_a_id) REFERENCES teams(id),
    FOREIGN KEY (team_b_id) REFERENCES teams(id),
    FOREIGN KEY (current_batsman_id) REFERENCES players(id),
    FOREIGN KEY (non_striker_id) REFERENCES players(id),
    FOREIGN KEY (current_bowler_id) REFERENCES players(id),
    FOREIGN KEY (opening_striker_id) REFERENCES players(id),
    FOREIGN KEY (opening_non_striker_id) REFERENCES players(id),
    FOREIGN KEY (opening_bowler_id) REFERENCES players(id)
  )`);

  await ensureColumn('matches', 'opening_striker_id', 'opening_striker_id INTEGER');
  await ensureColumn('matches', 'opening_non_striker_id', 'opening_non_striker_id INTEGER');
  await ensureColumn('matches', 'opening_bowler_id', 'opening_bowler_id INTEGER');
  await ensureColumn('matches', 'match_type', "match_type TEXT DEFAULT 'T20'");
  await ensureColumn('matches', 'venue', 'venue TEXT');
  await ensureColumn('matches', 'toss_winner_id', 'toss_winner_id INTEGER');
  await ensureColumn('matches', 'toss_decision', 'toss_decision TEXT');
  await ensureColumn('matches', 'target_runs', 'target_runs INTEGER');
  await ensureColumn('matches', 'description', 'description TEXT');
  await run(`UPDATE matches SET match_type = 'T20' WHERE match_type IS NULL`);

  await run(`CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    ball_number INTEGER NOT NULL,
    striker_id INTEGER,
    bowler_id INTEGER,
    runs_off_bat INTEGER NOT NULL DEFAULT 0,
    extra_type TEXT,
    extra_runs INTEGER NOT NULL DEFAULT 0,
    is_wicket INTEGER NOT NULL DEFAULT 0,
    dismissal_text TEXT,
    legal_ball INTEGER NOT NULL DEFAULT 1,
    prev_striker_id INTEGER,
    prev_non_striker_id INTEGER,
    prev_bowler_id INTEGER,
    next_striker_id INTEGER,
    next_non_striker_id INTEGER,
    next_bowler_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (striker_id) REFERENCES players(id),
    FOREIGN KEY (bowler_id) REFERENCES players(id)
  )`);

  await ensureColumn('balls', 'prev_striker_id', 'prev_striker_id INTEGER');
  await ensureColumn('balls', 'prev_non_striker_id', 'prev_non_striker_id INTEGER');
  await ensureColumn('balls', 'prev_bowler_id', 'prev_bowler_id INTEGER');
  await ensureColumn('balls', 'next_striker_id', 'next_striker_id INTEGER');
  await ensureColumn('balls', 'next_non_striker_id', 'next_non_striker_id INTEGER');
  await ensureColumn('balls', 'next_bowler_id', 'next_bowler_id INTEGER');
  await ensureColumn('balls', 'client_event_id', 'client_event_id TEXT');

  await run(`CREATE TABLE IF NOT EXISTS sync_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    client_event_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    status TEXT NOT NULL,
    request_json TEXT,
    response_json TEXT,
    error_text TEXT,
    actor TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(match_id, client_event_id),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  )`);

  await run(
    `UPDATE matches
     SET opening_striker_id = COALESCE(opening_striker_id, current_batsman_id),
         opening_non_striker_id = COALESCE(opening_non_striker_id, non_striker_id),
         opening_bowler_id = COALESCE(opening_bowler_id, current_bowler_id)`
  );

  await run(`CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT,
    actor TEXT,
    actor_role TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    payload_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await run('CREATE INDEX IF NOT EXISTS idx_balls_match ON balls(match_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status)');
  await run('CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC)');
  await run('CREATE UNIQUE INDEX IF NOT EXISTS idx_balls_match_client_event ON balls(match_id, client_event_id) WHERE client_event_id IS NOT NULL');
  await run('CREATE INDEX IF NOT EXISTS idx_sync_match_created ON sync_events(match_id, created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_players_name ON players(name)');
  await run('CREATE INDEX IF NOT EXISTS idx_team_players_player ON team_players(player_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_balls_striker ON balls(striker_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_balls_bowler ON balls(bowler_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_balls_match_legal ON balls(match_id, legal_ball)');
  await run('CREATE INDEX IF NOT EXISTS idx_matches_team_a ON matches(team_a_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_matches_team_b ON matches(team_b_id)');

  // ── New columns on balls ──────────────────────────────────────────────────────
  await ensureColumn('balls', 'over_number', 'over_number INTEGER');
  await ensureColumn('balls', 'ball_in_over', 'ball_in_over INTEGER');
  await ensureColumn('balls', 'innings', 'innings INTEGER DEFAULT 1');
  await ensureColumn('balls', 'commentary', 'commentary TEXT');

  // ── New columns on matches ────────────────────────────────────────────────────
  await ensureColumn('matches', 'result_text', 'result_text TEXT');
  await ensureColumn('matches', 'completed_at', 'completed_at DATETIME');

  // ── New columns on players ────────────────────────────────────────────────────
  await ensureColumn('players', 'avatar_initials', 'avatar_initials TEXT');

  // ── Partnerships table ────────────────────────────────────────────────────────
  await run(`CREATE TABLE IF NOT EXISTS partnerships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    innings INTEGER NOT NULL DEFAULT 1,
    wicket_number INTEGER NOT NULL,
    bat1_id INTEGER,
    bat2_id INTEGER,
    runs INTEGER NOT NULL DEFAULT 0,
    balls INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_partnerships_match ON partnerships(match_id, innings, is_active)');

  // ── Over summaries table ──────────────────────────────────────────────────────
  await run(`CREATE TABLE IF NOT EXISTS over_summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    innings INTEGER NOT NULL DEFAULT 1,
    over_number INTEGER NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0,
    wickets INTEGER NOT NULL DEFAULT 0,
    legal_balls INTEGER NOT NULL DEFAULT 0,
    extras INTEGER NOT NULL DEFAULT 0,
    bowler_id INTEGER,
    UNIQUE(match_id, innings, over_number),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_over_summaries_match ON over_summaries(match_id, innings)');
}


module.exports = {
  db,
  run,
  get,
  all,
  initDb,
  transaction,
};
