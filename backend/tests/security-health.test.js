import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';

describe('API Reliability, Health Probes, Security Headers & RBAC', () => {
  let app;
  let studentToken;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const studentLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026001', password: env.DEFAULT_STUDENT_PASSWORD });
    studentToken = studentLogin.body.data.accessToken;
  });

  it('exposes /api/health and /api/health/ready with runtime metrics and zero credential leaks', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('healthy');
    expect(res.body.executionQueue).toBeDefined();
    expect(res.body.database).toBeDefined();
    expect(res.body.database.uri).toBeUndefined();
    expect(res.body.redis).toBeDefined();
    expect(res.body.memoryMb.rss).toBeGreaterThan(0);

    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.status).toBe('ready');
  });

  it('enforces authentication (401) and admin RBAC (403) across protected routes', async () => {
    const unauth = await request(app).get('/api/v1/contests');
    expect(unauth.status).toBe(401);

    const studentAdminAttempt = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ title: 'Unauthorized Contest' });
    expect(studentAdminAttempt.status).toBe(403);
  });

  it('returns structured JSON 400 on malformed JSON and 404 on unknown endpoints', async () => {
    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"identifier": invalid_json');
    expect(badJson.status).toBe(400);
    expect(badJson.body.success).toBe(false);
    expect(badJson.body.error.code).toBe('INVALID_JSON');

    const missing = await request(app).get('/api/v1/non-existent-route-xyz');
    expect(missing.status).toBe(404);
    expect(missing.body.success).toBe(false);
  });
});
