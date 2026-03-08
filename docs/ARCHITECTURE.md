# Enterprise Architecture (Current)

## Layers
- **Presentation:** Vanilla JS SPA (`public/`)
- **API Layer:** Express (`src/server.js`)
- **Persistence:** SQLite (`src/db.js`)

## Enterprise Additions
- Request correlation (`x-request-id`)
- Liveness + readiness probes (`/health/live`, `/health/ready`)
- Optional API key enforcement (`REQUIRE_API_KEY=true`, `ENTERPRISE_API_KEY=...`)
- Role-based mutation guard (`x-role: admin|scorer`)
- Durable audit events (`audit_logs` table)
- Lightweight operational metrics (`/api/metrics`)

## Data Governance
- Every mutation writes an audit record:
  - actor
  - role
  - action
  - entity reference
  - payload snapshot

## Scale Considerations
- Current storage is SQLite (single-writer constraints).
- Indexes added for common lookups.
- Recommended next step for enterprise throughput: PostgreSQL + queue-backed analytics.
