# Cricket MVP → Enterprise Foundation

A CricHeroes-like scoring platform built with Express + SQLite + vanilla frontend, now hardened with enterprise-grade controls.

## Enterprise Features Added
- Request tracing (`x-request-id` on every response)
- Liveness and readiness probes
  - `GET /health/live`
  - `GET /health/ready`
- Configurable API key protection for write paths
- Fine-grained role authorization (`viewer|scorer|admin` with permissions)
- Full audit trail (`audit_logs`) for mutations
- Offline-safe draft sync with idempotent client event IDs
  - `POST /api/matches/:id/sync`
  - `GET /api/matches/:id/recovery`
- Fast mobile scoring UX (QuickPad, keyboard shortcuts, offline outbox)
- Operational counters endpoint (`GET /api/metrics`)

## Environment Variables
- `PORT` (default `3000`)
- `ENTERPRISE_API_KEY` (if set, write requests must include matching `x-api-key`)
- `REQUIRE_API_KEY=true|false` (enforces API key gate when true)

## Local Run
```bash
npm install
npm run seed
npm start
```

## Test
```bash
npm test
```

## Core APIs
- Teams, players, team-player assignment
- Match creation and ball-by-ball scoring (with undo)
- Offline sync + recovery endpoints for draft replay
- Analytics widgets, metrics, audit logs

## Docs
- `docs/IMPLEMENTATION_PLAN.md`
- `docs/ARCHITECTURE.md`
