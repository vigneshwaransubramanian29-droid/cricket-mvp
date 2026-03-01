# Cricket MVP (CricHeroes-like)

A simple MVP cricket scoring web app built with:
- **Backend:** Node.js + Express + SQLite
- **Frontend:** Vanilla HTML/CSS/JS

## Features

1. Create teams and players
2. Create matches (Team A vs Team B)
3. Ball-by-ball scoring:
   - Runs off bat
   - Wicket flag + dismissal note
   - Extras (wide/no-ball)
   - Over progression based on legal deliveries
4. Live scorecard:
   - Total runs / wickets / overs
   - Current batsmen basic stats (runs, balls)
5. Match list and match detail pages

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

## Seed Minimal Data

```bash
npm run seed
```

This creates:
- Teams: Mumbai Blasters, Delhi Strikers
- A few players in each team

## API Highlights

- `GET /api/teams`
- `POST /api/teams`
- `GET /api/players?teamId=1`
- `POST /api/players`
- `POST /api/matches`
- `GET /api/matches`
- `GET /api/matches/:id`
- `POST /api/matches/:id/balls`

## Validation & Error Handling

Basic validation is included for:
- Required names and IDs
- Team selection for match creation
- Overs range (1–50)
- Runs and extras numeric bounds
- Extra type values (`wide`, `no-ball`)

Errors return JSON with a readable `error` message.

## Notes

- This is a single-innings MVP focused on live scoring workflow.
- Strike updates are handled automatically from runs and over completion.
