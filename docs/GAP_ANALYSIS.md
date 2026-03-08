# Gap Analysis (Enterprise CricHeroes Upgrade)

## Baseline Observed
- Strong core existed: teams, players, match creation, ball-by-ball scoring, undo, audit logs, basic analytics.
- Missing production-critical depth in workflow and resilience:
  1. Offline-safe scoring sync with idempotency and replay protection.
  2. Fine-grained role permissions (scorer was effectively admin for most writes).
  3. Error recovery endpoints for scorers after network disruption.
  4. High-velocity scoring UX (keyboard shortcuts, quickpad, mobile-friendly flow).
  5. Analytics widgets for match operations dashboard.

## Prioritized Gap Closure

### P0 (implemented)
- **Offline-safe draft sync**
  - Added client event id support (`balls.client_event_id`).
  - Added `sync_events` ledger table for applied/failed sync tracking.
  - Added `POST /api/matches/:id/sync` to batch/replay offline events.
  - Added idempotency guard on `/api/matches/:id/balls` for duplicate event IDs.

- **Role-based controls (enforced)**
  - Added permission model:
    - viewer: read only
    - scorer: read + score + sync
    - admin: full manage + governance
  - Restricted admin-only routes (team/player management, audit access).

- **Error recovery**
  - Added `GET /api/matches/:id/recovery` exposing checkpoint + failed sync diagnostics.

### P1 (implemented)
- **Fast scoring UX**
  - New QuickPad scoring tiles (0/1/2/3/4/6 + wicket + extras).
  - Keyboard shortcuts (0/1/2/3/4/6/W/N/D).
  - Inline offline queue status and one-tap sync.

- **Offline-first frontend behavior**
  - Local outbox in browser storage.
  - Auto-sync on match load when pending events exist.
  - Graceful fallback: failed live submit is queued instead of lost.

### P2 (implemented)
- **Analytics widgets**
  - Added run-rate and wicket trend widgets in analytics payload + UI cards.

## Remaining gaps (next cycle)
1. Full conflict-resolution UI when outbox event fails due to lineup mismatch.
2. Per-ball edit/reconcile (currently undo-only).
3. Multi-innings support and chase context widgets.
4. Push notifications/WebSocket for multi-device scorer coordination.
5. Strong auth integration (JWT/OIDC) replacing header-only model.
