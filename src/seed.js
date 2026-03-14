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

  // Teams
  const teamNames = ['Mumbai Blasters', 'Delhi Strikers', 'Chennai Kings', 'Kolkata Tigers'];
  for (const teamName of teamNames) {
    await run('INSERT OR IGNORE INTO teams(name) VALUES (?)', [teamName]);
  }

  const [mumbai, delhi, chennai, kolkata] = await Promise.all(
    teamNames.map((n) => get('SELECT id FROM teams WHERE name = ?', [n]))
  );

  // Extended player roster
  const players = [
    // Mumbai Blasters
    { name: 'Rohit', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'Part-time off-break', notes: 'Powerplay specialist, reads the field exceptionally well', contact: '@rohit' },
    { name: 'Ishan', role: 'Wicket-keeper Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Explosive opener, strong on the leg side', contact: '@ishan' },
    { name: 'Sky', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: '360-degree player, unconventional shots', contact: '@sky' },
    { name: 'Hardik', role: 'All-rounder', batting_style: 'Right-hand bat', bowling_style: 'Right-arm fast-medium', notes: 'Death overs finisher, dangerous with the ball too', contact: '@hardik' },
    { name: 'Bumrah', role: 'Bowler', batting_style: 'Right-hand bat', bowling_style: 'Right-arm fast', notes: 'Yorker specialist, best in the death', contact: '@bumrah' },
    { name: 'Pollard', role: 'All-rounder', batting_style: 'Right-hand bat', bowling_style: 'Right-arm medium', notes: 'Big-hitting middle-order, handy with the ball', contact: '@pollard' },
    // Delhi Strikers
    { name: 'Warner', role: 'Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Aggressive anchor opener, prolific run scorer', contact: '@warner' },
    { name: 'Shaw', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: 'Quick starts, great eye and wrist play', contact: '@shaw' },
    { name: 'Pant', role: 'Wicket-keeper Batter', batting_style: 'Left-hand bat', bowling_style: 'None', notes: 'Counter-attacking middle-order, big hitter', contact: '@pant' },
    { name: 'Axar', role: 'All-rounder', batting_style: 'Left-hand bat', bowling_style: 'Left-arm orthodox', notes: 'Control in middle overs, useful lower-order bat', contact: '@axar' },
    { name: 'Ashwin', role: 'Bowler', batting_style: 'Right-hand bat', bowling_style: 'Right-arm off-break', notes: 'Thinker, sets up batsmen with variations', contact: '@ashwin' },
    { name: 'Nortje', role: 'Bowler', batting_style: 'Right-hand bat', bowling_style: 'Right-arm fast', notes: 'Pace and bounce, skiddy on hard surfaces', contact: '@nortje' },
    // Chennai Kings
    { name: 'Dhoni', role: 'Wicket-keeper Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: 'Finisher extraordinaire, ice-cool under pressure', contact: '@dhoni' },
    { name: 'Raina', role: 'All-rounder', batting_style: 'Left-hand bat', bowling_style: 'Right-arm off-break', notes: 'Mr. IPL, brilliant in the covers', contact: '@raina' },
    { name: 'Jadeja', role: 'All-rounder', batting_style: 'Left-hand bat', bowling_style: 'Left-arm orthodox', notes: 'Athletic fielder, impactful at No. 7', contact: '@jadeja' },
    // Kolkata Tigers
    { name: 'Russell', role: 'All-rounder', batting_style: 'Right-hand bat', bowling_style: 'Right-arm fast-medium', notes: 'Most explosive T20 hitter in world cricket', contact: '@russell' },
    { name: 'Narine', role: 'All-rounder', batting_style: 'Left-hand bat', bowling_style: 'Right-arm off-break', notes: 'Mystery spinner, effective pinch-hitter at top', contact: '@narine' },
    { name: 'Iyer', role: 'Batter', batting_style: 'Right-hand bat', bowling_style: 'None', notes: 'Technically sound middle-order anchor', contact: '@iyer' },
  ];

  const ids = {};
  for (const p of players) {
    ids[p.name] = await ensurePlayer(p);
  }

  // Assign players to teams
  for (const name of ['Rohit', 'Ishan', 'Sky', 'Hardik', 'Bumrah', 'Pollard']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [mumbai.id, ids[name]]);
  }
  for (const name of ['Warner', 'Shaw', 'Pant', 'Axar', 'Ashwin', 'Nortje']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [delhi.id, ids[name]]);
  }
  for (const name of ['Dhoni', 'Raina', 'Jadeja']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [chennai.id, ids[name]]);
  }
  for (const name of ['Russell', 'Narine', 'Iyer']) {
    await run('INSERT OR IGNORE INTO team_players(team_id, player_id) VALUES (?, ?)', [kolkata.id, ids[name]]);
  }

  // Create a sample completed match with rich metadata
  const existingMatch = await get('SELECT id FROM matches WHERE description = ?', ['Season Opener — Seed Match']);
  if (!existingMatch) {
    const matchResult = await run(
      `INSERT INTO matches(team_a_id, team_b_id, overs_limit, match_type, venue, toss_winner_id, toss_decision, description,
        current_batsman_id, non_striker_id, current_bowler_id,
        opening_striker_id, opening_non_striker_id, opening_bowler_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED')`,
      [mumbai.id, delhi.id, 20, 'T20', 'Wankhede Stadium, Mumbai',
       ids['Rohit'], 'bat', 'Season Opener — Seed Match',
       ids['Rohit'], ids['Ishan'], ids['Axar'],
       ids['Rohit'], ids['Ishan'], ids['Axar']]
    );

    // Seed some balls for the sample match so analytics work
    const matchId = matchResult.id;
    const sampleBalls = [
      // Over 1 — Axar bowling
      { striker: 'Rohit', bowler: 'Axar', runs: 0, legal: 1 },
      { striker: 'Rohit', bowler: 'Axar', runs: 1, legal: 1 },
      { striker: 'Ishan', bowler: 'Axar', runs: 4, legal: 1 },
      { striker: 'Ishan', bowler: 'Axar', runs: 0, legal: 1 },
      { striker: 'Ishan', bowler: 'Axar', runs: 6, legal: 1 },
      { striker: 'Ishan', bowler: 'Axar', runs: 2, legal: 1 },
      // Over 2 — Ashwin bowling
      { striker: 'Rohit', bowler: 'Ashwin', runs: 4, legal: 1 },
      { striker: 'Rohit', bowler: 'Ashwin', runs: 0, legal: 1 },
      { striker: 'Rohit', bowler: 'Ashwin', runs: 6, legal: 1 },
      { striker: 'Rohit', bowler: 'Ashwin', runs: 1, legal: 1 },
      { striker: 'Ishan', bowler: 'Ashwin', runs: 2, legal: 1 },
      { striker: 'Ishan', bowler: 'Ashwin', runs: 0, legal: 1 },
    ];

    let prevStriker = ids['Rohit'];
    let prevNonStriker = ids['Ishan'];
    let prevBowler = ids['Axar'];

    for (let i = 0; i < sampleBalls.length; i++) {
      const sb = sampleBalls[i];
      const strikerId = ids[sb.striker];
      const bowlerId = ids[sb.bowler];
      const legalCount = sampleBalls.slice(0, i + 1).filter((b) => b.legal).length;

      let nextStriker = strikerId;
      let nextNonStriker = strikerId === ids['Rohit'] ? ids['Ishan'] : ids['Rohit'];
      if (sb.runs % 2 === 1) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      if (sb.legal && legalCount % 6 === 0) [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];

      await run(
        `INSERT INTO balls(match_id, ball_number, striker_id, bowler_id, runs_off_bat, extra_type,
          extra_runs, is_wicket, legal_ball, prev_striker_id, prev_non_striker_id, prev_bowler_id,
          next_striker_id, next_non_striker_id, next_bowler_id)
         VALUES (?, ?, ?, ?, ?, NULL, 0, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [matchId, i + 1, strikerId, bowlerId, sb.runs, sb.legal ? 1 : 0,
         prevStriker, prevNonStriker, prevBowler, nextStriker, nextNonStriker, bowlerId]
      );

      prevStriker = nextStriker;
      prevNonStriker = nextNonStriker;
      prevBowler = bowlerId;
    }

    await run(`UPDATE matches SET current_batsman_id = ?, non_striker_id = ?, current_bowler_id = ? WHERE id = ?`,
      [prevStriker, prevNonStriker, prevBowler, matchId]);
  }

  console.log('✓ Seed complete: 4 teams, 18 players, 1 completed sample match.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
