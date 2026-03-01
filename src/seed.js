const { initDb, run, get } = require('./db');

async function seed() {
  await initDb();

  const teams = ['Mumbai Blasters', 'Delhi Strikers'];

  for (const teamName of teams) {
    await run('INSERT OR IGNORE INTO teams(name) VALUES (?)', [teamName]);
  }

  const mumbai = await get('SELECT id FROM teams WHERE name = ?', ['Mumbai Blasters']);
  const delhi = await get('SELECT id FROM teams WHERE name = ?', ['Delhi Strikers']);

  const mumbaiPlayers = ['Rohit', 'Ishan', 'Sky', 'Hardik'];
  const delhiPlayers = ['Warner', 'Shaw', 'Pant', 'Axar'];

  for (const p of mumbaiPlayers) {
    await run('INSERT OR IGNORE INTO players(team_id, name) VALUES (?, ?)', [mumbai.id, p]);
  }
  for (const p of delhiPlayers) {
    await run('INSERT OR IGNORE INTO players(team_id, name) VALUES (?, ?)', [delhi.id, p]);
  }

  console.log('Seed data inserted (or already present).');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
