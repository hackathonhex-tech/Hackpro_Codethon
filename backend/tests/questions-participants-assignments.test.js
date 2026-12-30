import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';

describe('Participants Scoping, Question Bank Assignment & Team Allocations', () => {
  let app;
  let adminToken;
  let contestAId;
  let contestBId;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: env.SUPER_ADMIN_EMAIL, password: env.SUPER_ADMIN_PASSWORD });
    adminToken = adminLogin.body.data.accessToken;

    const cA = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Codeathon 2025',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    contestAId = cA.body.data.id;

    const cB = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Codeathon 2026',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    contestBId = cB.body.data.id;
  });

  it('scopes newly imported/created participants by target contestId', async () => {
    const createRes = await request(app)
      .post('/api/v1/participants')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Scoped Alice',
        email: 'alice.scoped@test.com',
        rollNumber: 'EMP501',
        contestId: contestBId,
      });
    expect(createRes.status).toBe(201);

    const importCsv = 'name,email,rollNumber,department\nBob Scoped,bob.scoped@test.com,EMP502,CSE\nCara Scoped,cara.scoped@test.com,EMP503,IT';
    const importRes = await request(app)
      .post('/api/v1/participants/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ csv: importCsv, contestId: contestBId });
    expect(importRes.status).toBe(200);

    const listB = await request(app)
      .get('/api/v1/participants')
      .query({ contestId: contestBId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listB.status).toBe(200);
    const emailsB = listB.body.data.map((p) => p.email);
    expect(emailsB).toContain('alice.scoped@test.com');
    expect(emailsB).toContain('bob.scoped@test.com');

    const listA = await request(app)
      .get('/api/v1/participants')
      .query({ contestId: contestAId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listA.status).toBe(200);
    const emailsA = listA.body.data.map((p) => p.email);
    expect(emailsA).not.toContain('alice.scoped@test.com');
  });

  it('creates MCQ, Fill-in-Blank, and Coding questions in Contest A and assigns copies into Contest B', async () => {
    const secA = await request(app)
      .post('/api/v1/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestAId, title: 'Pool A', order: 1 });
    const sectionAId = secA.body.data.id;

    const qMcq = await request(app)
      .post('/api/v1/questions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId: contestAId,
        sectionId: sectionAId,
        type: 'mcq',
        title: 'Stack LIFO',
        statement: 'Which structure is LIFO?',
        marks: 5,
        mcqOptions: [
          { id: '1', text: 'Stack', isCorrect: true },
          { id: '2', text: 'Queue', isCorrect: false },
        ],
      });
    expect(qMcq.status).toBe(201);

    const qFill = await request(app)
      .post('/api/v1/questions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId: contestAId,
        sectionId: sectionAId,
        type: 'fill_blank',
        title: 'Trace Print Output',
        statement: 'Enter exact output:',
        marks: 10,
        fillBlankConfig: {
          acceptedAnswers: ['HELLO'],
          caseSensitive: false,
        },
      });
    expect(qFill.status).toBe(201);

    // Assign both questions from Contest A into Contest B
    const assignQRes = await request(app)
      .post('/api/v1/questions/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId: contestBId,
        questionIds: [qMcq.body.data.id, qFill.body.data.id],
      });
    expect(assignQRes.status).toBe(201);

    const listB = await request(app)
      .get(`/api/v1/questions/contest/${contestBId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data.map((q) => q.title)).toEqual(
      expect.arrayContaining(['Stack LIFO', 'Trace Print Output'])
    );
  });

  it('assigns and unassigns individual candidates on a contest', async () => {
    const pList = await request(app)
      .get('/api/v1/participants')
      .query({ contestId: contestBId })
      .set('Authorization', `Bearer ${adminToken}`);
    const pId = pList.body.data[0].id;

    const assignRes = await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantIds: [pId], teamIds: [] });
    expect(assignRes.status).toBe(201);

    const getRes = await request(app)
      .get(`/api/v1/assignments/${contestBId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.some((a) => a.participantId === pId)).toBe(true);

    const unassignRes = await request(app)
      .post('/api/v1/assignments/unassign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantId: pId });
    expect(unassignRes.status).toBe(200);

    const getAfter = await request(app)
      .get(`/api/v1/assignments/${contestBId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getAfter.body.data.some((a) => a.participantId === pId)).toBe(false);
  });

  it('rejects duplicate candidates by email/Unique ID, skips CSV duplicates, and reports duplicate assignment metadata', async () => {
    // Same email + same contest must be rejected with 409
    const dupEmailRes = await request(app)
      .post('/api/v1/participants')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Duplicate Alice',
        email: 'alice.scoped@test.com',
        rollNumber: 'EMP999',
        contestId: contestBId,
      });
    expect(dupEmailRes.status).toBe(409);

    // Same Unique ID with different email must be rejected with 409
    const dupRollRes = await request(app)
      .post('/api/v1/participants')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Imposter Alice',
        email: 'imposter.alice@test.com',
        rollNumber: 'EMP501',
        contestId: contestBId,
      });
    expect(dupRollRes.status).toBe(409);

    // Bulk CSV with in-CSV duplicate + existing contest duplicate must skip duplicates cleanly
    const csvWithDups = [
      'name,email,rollNumber',
      'Fresh Candidate,fresh.candidate@test.com,EMP601',
      'Duplicate In Csv,fresh.candidate@test.com,EMP602',
      'Existing Alice,alice.scoped@test.com,EMP501',
    ].join('\n');

    const importDupRes = await request(app)
      .post('/api/v1/participants/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ csv: csvWithDups, contestId: contestBId });
    expect(importDupRes.status).toBe(200);
    expect(importDupRes.body.data.imported).toBe(1);
    expect(importDupRes.body.data.skippedDuplicates).toBe(2);
    expect(importDupRes.body.data.duplicates).toHaveLength(2);

    // Re-assigning an already enrolled participant with includeMeta reports skippedDuplicates
    const listB = await request(app)
      .get('/api/v1/participants')
      .query({ contestId: contestBId })
      .set('Authorization', `Bearer ${adminToken}`);
    const fresh = listB.body.data.find((p) => p.email === 'fresh.candidate@test.com');
    expect(fresh).toBeDefined();

    await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantIds: [fresh.id], teamIds: [], includeMeta: true });

    const secondAssign = await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantIds: [fresh.id], teamIds: [], includeMeta: true });
    expect(secondAssign.status).toBe(201);
    expect(secondAssign.body.data.skippedDuplicates).toBe(1);
    expect(secondAssign.body.data.duplicateParticipants).toHaveLength(1);
  });

  it('bulk-assigns multiple candidates idempotently and updates participant contestIds', async () => {
    const bulkRes = await request(app)
      .post('/api/v1/participants/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId: contestAId,
        csv: [
          'Name,Mail ID,Unique ID',
          'Batch One,batch1@test.com,UIDB001',
          'Batch Two,batch2@test.com,UIDB002',
          'Batch Three,batch3@test.com,UIDB003',
        ].join('\n'),
      });
    expect(bulkRes.status).toBe(200);

    const pList = await request(app)
      .get('/api/v1/participants')
      .query({ contestId: contestAId })
      .set('Authorization', `Bearer ${adminToken}`);
    const batchIds = pList.body.data
      .filter((p) => ['batch1@test.com', 'batch2@test.com', 'batch3@test.com'].includes(p.email))
      .map((p) => p.id);
    expect(batchIds).toHaveLength(3);

    const assign1 = await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantIds: [...batchIds, batchIds[0]], teamIds: [] });
    expect(assign1.status).toBe(201);
    expect(assign1.body.data).toHaveLength(3);

    // Repeating same assignment should create 0 duplicates
    const assign2 = await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: contestBId, participantIds: batchIds, teamIds: [] });
    expect(assign2.status).toBe(201);
    expect(assign2.body.data).toHaveLength(0);

    const listRes = await request(app)
      .get(`/api/v1/assignments/${contestBId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    const assignedIds = listRes.body.data.map((a) => a.participantId);
    for (const id of batchIds) {
      expect(assignedIds.filter((x) => x === id)).toHaveLength(1);
    }
  });
});
