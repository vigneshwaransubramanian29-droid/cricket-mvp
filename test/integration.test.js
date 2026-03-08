const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const PORT = 3210;
const BASE = `http://127.0.0.1:${PORT}`;
const API_KEY = 'test-key';
const DB_PATH = path.join(__dirname, 'tmp-test.sqlite');

let server;

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function request(url, options = {}) {
  const res = await fetch(`${BASE}${url}`, options);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

test.before(async () => {
  try { fs.unlinkSync(DB_PATH); } catch {}

  server = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_PATH,
      REQUIRE_API_KEY: 'true',
      ENTERPRISE_API_KEY: API_KEY,
    },
    stdio: 'ignore',
  });

  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${BASE}/health/live`);
      if (r.ok) return;
    } catch {}
    await wait(200);
  }
  throw new Error('Server did not start');
});

test.after(async () => {
  if (server) server.kill();
  try { fs.unlinkSync(DB_PATH); } catch {}
});

test('health endpoints work', async () => {
  const l = await request('/health/live');
  assert.equal(l.res.status, 200);
  const r = await request('/health/ready');
  assert.equal(r.res.status, 200);
});

test('write blocked without auth/role', async () => {
  const a = await request('/api/teams', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'NoAuth XI' }),
  });
  assert.equal(a.res.status, 401);

  const b = await request('/api/teams', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': API_KEY },
    body: JSON.stringify({ name: 'NoRole XI' }),
  });
  assert.equal(b.res.status, 403);
});

test('scorer cannot access admin management routes', async () => {
  const scorerHeaders = {
    'content-type': 'application/json',
    'x-api-key': API_KEY,
    'x-role': 'scorer',
    'x-actor': 'field-scorer',
  };

  const createTeam = await request('/api/teams', {
    method: 'POST',
    headers: scorerHeaders,
    body: JSON.stringify({ name: 'ScorerDenied XI' }),
  });
  assert.equal(createTeam.res.status, 403);
});

test('authorized write + audit + metrics', async () => {
  const headers = {
    'content-type': 'application/json',
    'x-api-key': API_KEY,
    'x-role': 'admin',
    'x-actor': 'ci-test',
  };

  const createTeam = await request('/api/teams', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Enterprise XI' }),
  });
  assert.equal(createTeam.res.status, 201);

  const metrics = await request('/api/metrics');
  assert.equal(metrics.res.status, 200);
  assert.ok(metrics.data.teams >= 1);

  const audits = await request('/api/audit-logs?limit=5', { headers });
  assert.equal(audits.res.status, 200);
  assert.ok(Array.isArray(audits.data));
  assert.ok(audits.data.some((x) => x.action === 'team.create'));
});

test('offline sync + idempotent ball events', async () => {
  const admin = {
    'content-type': 'application/json',
    'x-api-key': API_KEY,
    'x-role': 'admin',
    'x-actor': 'ops-admin',
  };
  const scorer = {
    'content-type': 'application/json',
    'x-api-key': API_KEY,
    'x-role': 'scorer',
    'x-actor': 'mobile-scorer',
  };

  const ta = await request('/api/teams', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'A-Team Sync' }) });
  const tb = await request('/api/teams', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'B-Team Sync' }) });
  assert.equal(ta.res.status, 201);
  assert.equal(tb.res.status, 201);

  const p1 = await request('/api/players/master', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Striker One', role: 'Batter', battingStyle: 'RHB', bowlingStyle: 'NA' }) });
  const p2 = await request('/api/players/master', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Non Striker', role: 'Batter', battingStyle: 'LHB', bowlingStyle: 'NA' }) });
  const p3 = await request('/api/players/master', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Bowler One', role: 'Bowler', battingStyle: 'RHB', bowlingStyle: 'RAMF' }) });

  await request(`/api/teams/${ta.data.id}/players`, { method: 'POST', headers: admin, body: JSON.stringify({ playerId: p1.data.id }) });
  await request(`/api/teams/${ta.data.id}/players`, { method: 'POST', headers: admin, body: JSON.stringify({ playerId: p2.data.id }) });
  await request(`/api/teams/${tb.data.id}/players`, { method: 'POST', headers: admin, body: JSON.stringify({ playerId: p3.data.id }) });

  const m = await request('/api/matches', {
    method: 'POST',
    headers: scorer,
    body: JSON.stringify({ teamAId: ta.data.id, teamBId: tb.data.id, oversLimit: 2, strikerId: p1.data.id, nonStrikerId: p2.data.id, bowlerId: p3.data.id }),
  });
  assert.equal(m.res.status, 201);

  const eventId = 'fixed-event-1';
  const first = await request(`/api/matches/${m.data.id}/balls`, {
    method: 'POST',
    headers: scorer,
    body: JSON.stringify({ runs: 1, clientEventId: eventId }),
  });
  assert.equal(first.res.status, 201);

  const duplicate = await request(`/api/matches/${m.data.id}/balls`, {
    method: 'POST',
    headers: scorer,
    body: JSON.stringify({ runs: 1, clientEventId: eventId }),
  });
  assert.equal(duplicate.res.status, 200);
  assert.equal(duplicate.data.duplicate, true);

  const sync = await request(`/api/matches/${m.data.id}/sync`, {
    method: 'POST',
    headers: scorer,
    body: JSON.stringify({ events: [{ clientEventId: 'batch-event-2', type: 'ball.record', payload: { runs: 4 } }] }),
  });
  assert.equal(sync.res.status, 200);
  assert.ok(sync.data.results.some((r) => r.ok));

  const recovery = await request(`/api/matches/${m.data.id}/recovery`, { headers: scorer });
  assert.equal(recovery.res.status, 200);
  assert.equal(recovery.data.matchId, m.data.id);
});
