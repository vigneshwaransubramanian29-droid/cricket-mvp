# Cricket MVP (Mobile-first CricHeroes-like)

A lightweight cricket scoring MVP built with:
- **Backend:** Node.js + Express + SQLite
- **Frontend:** Vanilla HTML/CSS/JS (mobile-first)

## What’s New in This Upgrade

1. **Mobile-first dynamic UI**
   - Thumb-friendly quick scoring chips
   - Single-screen scorer (no navigation hops while scoring)
   - Sticky score header + instant toast feedback

2. **Player master data separated from team membership**
   - `players` is now the master profile table
   - `team_players` maps players to teams
   - Unassigning from team does **not** delete player profile

3. **Richer player details + validation**
   - Profile fields: `name`, `role`, `batting_style`, `bowling_style`, optional `notes`, optional `contact`
   - Server-side basic sanitization and required-field checks

4. **Analytics section**
   - Team-wise total matches
   - Player-wise runs + balls + strike rate
   - Recent match summaries

5. **Scoring UX speed improvements**
   - Ultra-quick one-tap bar for common events
   - Shot presets: defensive dot, single, two, boundary 4, six
   - Wicket/wide/no-ball quick chips
   - Advanced details inside expandable drawer
   - Undo last ball endpoint and UI button

## Project Structure

```txt
cricket-mvp/
  package.json
  data.sqlite (created at runtime)
  src/
    db.js
    server.js
    seed.js
  public/
    index.html
    styles.css
    app.js
```

## Setup

```bash
npm install
```

## Run

```bash
npm start
```

App runs at: `http://localhost:3000`

## Seed Demo Data

```bash
npm run seed
```

Creates:
- Teams: Mumbai Blasters, Delhi Strikers
- Master player profiles with role/style/contact-like fields
- Team assignments via mapping table

## API Highlights

### Teams
- `GET /api/teams`
- `POST /api/teams`

### Players (Master + Team Mapping)
- `GET /api/players/master`
- `POST /api/players/master`
- `PUT /api/players/master/:id`
- `GET /api/players?teamId=1` (team roster)
- `POST /api/teams/:id/players` (assign existing master player)
- `DELETE /api/teams/:id/players/:playerId` (unassign, keep master profile)

### Matches & Scoring
- `POST /api/matches`
- `GET /api/matches`
- `GET /api/matches/:id`
- `POST /api/matches/:id/balls`
- `POST /api/matches/:id/balls/undo`

### Analytics
- `GET /api/analytics`

## Schema Notes / Migration Compatibility

`initDb()` performs safe creation/migration in code:
- Adds player detail columns if missing
- Creates `team_players` and migrates legacy `players.team_id` memberships into mapping table
- Adds match opening context columns for safer scoring state handling
- Adds ball state snapshot columns used for undo

Legacy endpoints remain available:
- `GET /api/players?teamId=...`
- `POST /api/players` (create + assign)

## Scoring UX Tap Reduction (Common Actions)

### Before
Typical quick score path: open manual section + set fields + submit (~3 taps)

### Now
- Dot/1/2/4/6: **1 tap**
- Wicket/Wide/No-ball: **1 tap**
- Undo last ball: **1 tap**

That is roughly **66% fewer taps** for most common actions (3 → 1).

## Notes / Known Limitations

- Single-innings MVP flow retained.
- Undo currently reverts the most recent ball only.
- Strike-rate is batting SR from recorded striker events.
- No heavy charts used intentionally (simple tables/cards for speed and low bundle size).
