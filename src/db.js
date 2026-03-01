const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbPath = path.join(__dirname, '..', 'data.sqlite');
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

async function initDb() {
  await run('PRAGMA foreign_keys = ON');

  await run(`CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  await run(`CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
    UNIQUE(team_id, name)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_a_id INTEGER NOT NULL,
    team_b_id INTEGER NOT NULL,
    overs_limit INTEGER NOT NULL DEFAULT 20,
    innings INTEGER NOT NULL DEFAULT 1,
    current_batsman_id INTEGER,
    non_striker_id INTEGER,
    current_bowler_id INTEGER,
    status TEXT NOT NULL DEFAULT 'LIVE',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (team_a_id) REFERENCES teams(id),
    FOREIGN KEY (team_b_id) REFERENCES teams(id),
    FOREIGN KEY (current_batsman_id) REFERENCES players(id),
    FOREIGN KEY (non_striker_id) REFERENCES players(id),
    FOREIGN KEY (current_bowler_id) REFERENCES players(id)
  )`);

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
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (striker_id) REFERENCES players(id),
    FOREIGN KEY (bowler_id) REFERENCES players(id)
  )`);
}

module.exports = {
  db,
  run,
  get,
  all,
  initDb,
};
