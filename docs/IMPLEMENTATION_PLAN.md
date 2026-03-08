# CricHeroes Enterprise Upgrade Plan

## Target
Evolve `cricket-mvp` into a production-ready foundation with security, observability, governance, and verification.

## Phases
1. **Architecture hardening**
   - Request IDs, structured logs, health endpoints
   - Readiness checks and runtime safety limits
2. **Security & governance**
   - API key gate (optional via env)
   - Role-based write access (admin/scorer)
   - Audit log persistence for every write operation
3. **Core feature continuity**
   - Keep team/player/match/ball flow stable
   - Add metrics and audit APIs for ops visibility
4. **Testing & verification**
   - Integration tests with Node test runner
   - Smoke checks for health and RBAC behavior
5. **Documentation & refinements**
   - Enterprise runbook, env variables, known gaps

## Done Criteria
- Existing scorer workflows still operate.
- Security mode configurable by environment.
- All write operations auditable.
- Integration tests passing in CI/local.
