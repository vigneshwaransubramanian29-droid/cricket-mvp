const { initDb, run, get } = require('./db');

async function ensurePlayer(profile) {
  let existing = await get('SELECT id FROM players WHERE name = ?', [profile.name]);
  if (!existing) {
    const created = await run(
      `INSERT INTO players(name, role, batting_style, bowling_style, notes, contact)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [profile.name, profile.role, profile.batting_style, profile.bowling_style, profile.notes, profile.contact]
    );
    existing = { id: created.id };
  }
  return existing.id;
}

async function seed() {
  await initDb();

  const teams = ['Mumbai Blasters', 'Delhi Strikers'];
  for (const teamName of teams) {
    await run('INSERT OR IGNORE INTO teams(name) VALUES (?)', [teamName]);
  }

  const mumbai = await get('SELECT id FROM teams WHERE name = ?', ['Mumbai Blasters']);
  const delhi = await get('SELECT id FROM teams WHERE name = ?', ['Delhi Strikers']);

  const players = [
    { name: 'Rohit', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'Part-time off-break', notes: 'Powerplay specialist', contact: '@rohit' },
    { name: 'Ishan', role: 'Wicket-keeper Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Aggressive opener', contact: '@ishan' },
    { name: 'Sky', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: '360 player', contact: '@sky' },
    { name: 'Hardik', role: 'All-rounder', batting_style: 'Right-hand bat', bowling_style: 'Right-arm fast-medium', notes: 'Finisher + death overs', contact: '@hardik' },
    { name: 'Warner', role: 'Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Anchor opener', contact: '@warner' },
    { name: 'Shaw', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: 'Quick starts', contact: '@shaw' },
    { name: 'Pant', role: 'Wicket-keeper Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Middle-order aggressor', contact: '@pant' },
    { name: 'Axar', role: 'All-rounder', batting_style: 'Left-hand bat', bowling_style: 'Left-arm orthodox', notes: 'Control in middle overs', contact: '@axar' },
  ];

  const ids = {};
  for (const p of players) {
    ids[p.name] = await ensurePlayer(p);
  }

  for (const name of ['Rohit', 'Ishan', 'Sky', 'Hardik']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [mumbai.id, ids[name]]);
  }
  for (const name of ['Warner', 'Shaw', 'Pant', 'Axar']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [delhi.id, ids[name]]);
  }

  console.log('Seed data inserted (or already present).');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
