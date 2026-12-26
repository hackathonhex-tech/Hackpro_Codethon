import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { userRepository } from '../src/modules/users/users.repository.js';
import { participantRepository } from '../src/modules/participants/participants.repository.js';
import { assignmentRepository } from '../src/modules/assignments/assignments.repository.js';
import { questionRepository } from '../src/modules/questions/questions.repository.js';
import { hashPassword } from '../src/utils/password.js';
import {
  buildSebPlistDict,
  clearSebInstallerCache,
  computeSebConfigKey,
  computeSebRequestHash,
  resolveOfficialSebInstallers,
  sanitizeSebConfigForStudent,
  serializeSebPlistXml,
  verifySebRequest,
} from '../src/modules/seb/seb.service.js';

describe('Safe Exam Browser (SEB) Integration & Unit Tests', () => {
  let app;
  let adminToken;
  let studentToken;
  let studentId;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: env.SUPER_ADMIN_EMAIL,
        password: env.SUPER_ADMIN_PASSWORD,
      });
    adminToken = adminLogin.body.data.accessToken;

    const studentPass = 'SebPass@123';
    const passwordHash = await hashPassword(studentPass);
    const stuUser = await userRepository.create({
      email: 'seb.student@hackpro.dev',
      name: 'SEB Candidate',
      rollNumber: 'SEB001',
      role: 'student',
      roleId: 'student',
      isSuperAdmin: false,
      password: passwordHash,
      isActive: true,
    });
    studentId = String(stuUser.id || stuUser._id);
    await participantRepository.create({
      id: studentId,
      userId: studentId,
      email: 'seb.student@hackpro.dev',
      name: 'SEB Candidate',
      rollNumber: 'SEB001',
    });

    const stuLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: 'seb.student@hackpro.dev',
        password: studentPass,
      });
    expect(stuLogin.status).toBe(200);
    studentToken = stuLogin.body.data.accessToken;
  });

  describe('seb.service unit checks', () => {
    it('builds SEB plist XML, hashes quitPassword, and strips originatorVersion from Config Key', () => {
      const contest = {
        id: 'drive_123',
        title: 'SEB Exam',
        sebConfig: {
          enabled: true,
          strictKeyValidation: true,
          allowQuitAfterSubmit: true,
          quitPassword: 'ExitNow@99',
        },
      };

      const dict = buildSebPlistDict({
        contest,
        portalBaseUrl: 'https://contest.hackpro.in',
        apiBaseUrl: 'https://api.hackpro.in',
      });

      expect(dict.startURL).toBe('https://contest.hackpro.in/contest/drive_123');
      expect(dict.quitURL).toBe('https://contest.hackpro.in/seb-exit');
      expect(dict.allowSwitchToApplications).toBe(false);
      expect(dict.browserMediaCaptureCamera).toBe(true);
      expect(dict.browserMediaCaptureMicrophone).toBe(true);
      expect(dict.hashedQuitPassword).toMatch(/^[a-f0-9]{64}$/);
      expect(dict.hashedQuitPassword).not.toBe('ExitNow@99');

      const xml = serializeSebPlistXml(dict);
      expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(xml).toContain('<key>startURL</key>');
      expect(xml).toContain('<string>https://contest.hackpro.in/contest/drive_123</string>');

      const key1 = computeSebConfigKey(dict);
      const key2 = computeSebConfigKey({ ...dict, originatorVersion: 'SEB_Win_3.7.0' });
      expect(key1).toMatch(/^[a-f0-9]{64}$/);
      expect(key2).toBe(key1);
    });

    it('sanitizes student sebConfig without leaking quitPassword or customConfigKey', () => {
      const sanitized = sanitizeSebConfigForStudent({
        sebConfig: {
          enabled: true,
          strictKeyValidation: true,
          allowQuitAfterSubmit: false,
          quitPassword: 'SuperSecretQuitPassword',
          customConfigKey: 'abc123customkey',
        },
      });
      expect(sanitized).toEqual({
        enabled: true,
        strictKeyValidation: true,
        allowQuitAfterSubmit: false,
      });
      expect(sanitized.quitPassword).toBeUndefined();
      expect(sanitized.customConfigKey).toBeUndefined();
    });

    it('verifies ConfigKeyHash cleanly and rejects missing or mismatched SEB proofs', () => {
      const contest = {
        id: 'drive_verify_1',
        sebConfig: {
          enabled: true,
          strictKeyValidation: true,
          allowQuitAfterSubmit: true,
        },
      };
      const dict = buildSebPlistDict({
        contest,
        portalBaseUrl: 'https://contest.hackpro.in',
        apiBaseUrl: 'https://api.hackpro.in',
      });
      const configKey = computeSebConfigKey(dict);
      const pageUrl = 'https://contest.hackpro.in/contest/drive_verify_1';
      const reqHash = computeSebRequestHash(pageUrl, configKey);

      const okRes = verifySebRequest({
        contest,
        headers: {
          'user-agent': 'Mozilla/5.0 SEB/3.7.0',
          'x-safeexambrowser-configkeyhash': reqHash,
        },
        body: { sebPageUrl: pageUrl },
        portalBaseUrl: 'https://contest.hackpro.in',
        apiBaseUrl: 'https://api.hackpro.in',
      });
      expect(okRes.verified).toBe(true);
      expect(okRes.mode).toBe('request_hash_match');

      expect(() =>
        verifySebRequest({
          contest,
          headers: { 'user-agent': 'Mozilla/5.0 Chrome/120.0' },
          body: {},
          portalBaseUrl: 'https://contest.hackpro.in',
          apiBaseUrl: 'https://api.hackpro.in',
        })
      ).toThrow(/Safe Exam Browser/);

      expect(() =>
        verifySebRequest({
          contest,
          headers: {
            'user-agent': 'Mozilla/5.0 SEB/3.7.0',
            'x-safeexambrowser-configkeyhash': 'deadbeef'.repeat(8),
          },
          body: { sebPageUrl: pageUrl },
          portalBaseUrl: 'https://contest.hackpro.in',
          apiBaseUrl: 'https://api.hackpro.in',
        })
      ).toThrow(/mismatch/i);
    });
  });

  describe('SEB API & Exam Start Enforcement', () => {
    it('serves downloadable .seb config and blocks Chrome while permitting verified SEB attempts', async () => {
      const sebMcq = await questionRepository.create({
        contestId: 'global_bank',
        type: 'mcq',
        title: 'SEB Bank Q1',
        statement: 'Pick A',
        marks: 10,
        mcqOptions: [
          { text: 'A', isCorrect: true },
          { text: 'B', isCorrect: false },
        ],
      });
      const sebBankRes = await request(app)
        .post('/api/v1/question-banks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          code: 'SEB-BANK-26',
          name: 'SEB Question Pool',
          enableMcq: true,
          mcqQuestionsPerParticipant: 1,
          mcqQuestionIds: [String(sebMcq.id || sebMcq._id)],
          enableFillBlank: false,
          enableCoding: false,
        });
      expect(sebBankRes.status).toBe(201);
      const sebBankId = sebBankRes.body.data.id || sebBankRes.body.data._id;

      const createRes = await request(app)
        .post('/api/v1/contests')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          mode: 'assessment_drive',
          title: 'SEB Locked Drive',
          batchCode: 'SEBDRIVE26',
          questionBankId: String(sebBankId),
          activationMode: 'manual',
          status: 'live',
          isTurnedOff: false,
          startTime: new Date().toISOString(),
          endTime: new Date(Date.now() + 3600000).toISOString(),
          durationMinutes: 60,
          proctorConfig: {
            enabled: true,
            enableWebcam: false,
          },
          sebConfig: {
            enabled: true,
            strictKeyValidation: true,
            allowQuitAfterSubmit: true,
            quitPassword: 'AdminExit2026',
          },
        });
      expect(createRes.status).toBe(201);
      const contestId = createRes.body.data.id;

      await questionRepository.create({
        contestId,
        type: 'mcq',
        title: 'SEB Q1',
        statement: 'Pick A',
        marks: 10,
        mcqOptions: [
          { text: 'A', isCorrect: true },
          { text: 'B', isCorrect: false },
        ],
      });

      await assignmentRepository.create({
        contestId,
        participantId: studentId,
        assignedAt: new Date().toISOString(),
      });

      // 1. Unauthenticated .seb config download works for sebs:// launchers
      const sebFileRes = await request(app)
        .get(`/api/v1/seb/config/${contestId}?portalUrl=https%3A%2F%2Fcontest.hackpro.in`)
        .set('Host', 'api.hackpro.in');
      expect(sebFileRes.status).toBe(200);
      expect(sebFileRes.headers['content-type']).toContain('application/seb');
      expect(sebFileRes.text).toContain('https://contest.hackpro.in/contest/');
      const configKey = sebFileRes.headers['x-hackpro-seb-configkey'];
      expect(configKey).toMatch(/^[a-f0-9]{64}$/);

      // 2. Student overview hides quitPassword
      const overviewRes = await request(app)
        .get(`/api/v1/student/contests/${contestId}`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(overviewRes.status).toBe(200);
      expect(overviewRes.body.data.sebConfig.enabled).toBe(true);
      expect(overviewRes.body.data.sebConfig.quitPassword).toBeUndefined();

      // 3. Regular Chrome attempt start is blocked with 403
      const chromeStartRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/start`)
        .set('Authorization', `Bearer ${studentToken}`)
        .set('User-Agent', 'Mozilla/5.0 Chrome/120.0.0.0')
        .send({ rulesAccepted: true, privacyAccepted: true });
      expect(chromeStartRes.status).toBe(403);

      // 4. Verified SEB attempt start succeeds
      const pageUrl = `https://contest.hackpro.in/contest/${contestId}`;
      const requestHash = computeSebRequestHash(pageUrl, configKey);
      const sebStartRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/start`)
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('User-Agent', 'Mozilla/5.0 SEB/3.7.0')
        .send({
          rulesAccepted: true,
          privacyAccepted: true,
          sebDetected: true,
          sebConfigKeyHash: requestHash,
          sebPageUrl: pageUrl,
        });
      expect(sebStartRes.status).toBe(200);

      // 5. Resuming live attempt in Chrome without SEB header fails; with SEB header succeeds
      const chromeStateRes = await request(app)
        .get(`/api/v1/student/contests/${contestId}/state`)
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('User-Agent', 'Mozilla/5.0 Chrome/120.0.0.0');
      expect(chromeStateRes.status).toBe(403);

      const sebStateRes = await request(app)
        .get(`/api/v1/student/contests/${contestId}/state`)
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('User-Agent', 'Mozilla/5.0 SEB/3.7.0')
        .set('X-SafeExamBrowser-ConfigKeyHash', requestHash)
        .set('X-SafeExamBrowser-PageUrl', pageUrl);
      expect(sebStateRes.status).toBe(200);

      // 6. Personalized SEB handoff flow (POST /seb/launch -> GET /seb/config?lt=... -> POST /seb/exchange -> resume with handoff ConfigKeyHash)
      const launchRes = await request(app)
        .post(`/api/v1/seb/launch/${contestId}`)
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('X-Forwarded-Proto', 'https')
        .send({ portalUrl: 'https://contest.hackpro.in' });
      expect(launchRes.status).toBe(200);
      const { launchToken, configKey: handoffConfigKey, deepLinkUrl } = launchRes.body.data;
      expect(launchToken).toBeTruthy();
      expect(deepLinkUrl).toContain(`sebs://api.hackpro.in/api/v1/seb/config/${contestId}`);
      expect(deepLinkUrl).toContain(`lt=${launchToken}`);

      const handoffPlistRes = await request(app)
        .get(`/api/v1/seb/config/${contestId}?portalUrl=https%3A%2F%2Fcontest.hackpro.in&lt=${launchToken}`)
        .set('Host', 'api.hackpro.in')
        .set('X-Forwarded-Proto', 'https');
      expect(handoffPlistRes.status).toBe(200);
      expect(handoffPlistRes.text).toContain(`sebToken=${launchToken}`);
      expect(handoffPlistRes.headers['x-hackpro-seb-configkey']).toBe(handoffConfigKey);

      const exchangeRes = await request(app)
        .post('/api/v1/seb/exchange')
        .set('User-Agent', 'Mozilla/5.0 SEB/3.7.0')
        .send({ sebToken: launchToken, contestId, sebDetected: true });
      expect(exchangeRes.status).toBe(200);
      const exchangedToken = exchangeRes.body.data.accessToken;
      expect(exchangedToken).toBeTruthy();
      expect(exchangeRes.body.data.user.email).toBe('seb.student@hackpro.dev');

      const handoffPageUrl = `https://contest.hackpro.in/contest/${contestId}?sebToken=${launchToken}`;
      const handoffHash = computeSebRequestHash(handoffPageUrl, handoffConfigKey);
      const resumeWithHandoff = await request(app)
        .get(`/api/v1/student/contests/${contestId}/state`)
        .set('Authorization', `Bearer ${exchangedToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('X-Forwarded-Proto', 'https')
        .set('User-Agent', 'Mozilla/5.0 SEB/3.7.0')
        .set('X-SafeExamBrowser-ConfigKeyHash', handoffHash)
        .set('X-SafeExamBrowser-PageUrl', handoffPageUrl);
      expect(resumeWithHandoff.status).toBe(200);

      // Platform-variant hash from SEB client still succeeds via SEB-exchanged handoff session
      const resumeWithPlatformVariantHash = await request(app)
        .get(`/api/v1/student/contests/${contestId}/state`)
        .set('Authorization', `Bearer ${exchangedToken}`)
        .set('Origin', 'https://contest.hackpro.in')
        .set('Host', 'api.hackpro.in')
        .set('X-Forwarded-Proto', 'https')
        .set('User-Agent', 'Mozilla/5.0 SEB/3.7.0')
        .set('X-SafeExamBrowser-ConfigKeyHash', 'f'.repeat(64))
        .set('X-SafeExamBrowser-PageUrl', `https://contest.hackpro.in/contest/${contestId}`);
      expect(resumeWithPlatformVariantHash.status).toBe(200);
    });

    it('resolves official SEB installer links and serves in-portal download endpoints', async () => {
      clearSebInstallerCache();
      const mockFetch = async (url) => {
        if (String(url).includes('seb-win-refactoring')) {
          return {
            ok: true,
            json: async () => ({
              tag_name: 'v3.10.3',
              assets: [
                {
                  name: 'SEB_3.10.3.960_SetupBundle.exe',
                  size: 110_000_000,
                  browser_download_url:
                    'https://github.com/SafeExamBrowser/seb-win-refactoring/releases/download/v3.10.3/SEB_3.10.3.960_SetupBundle.exe',
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            tag_name: '3.7.2',
            assets: [
              {
                name: 'SafeExamBrowser-3.7.2.dmg',
                size: 42_000_000,
                browser_download_url:
                  'https://github.com/SafeExamBrowser/seb-mac/releases/download/3.7.2/SafeExamBrowser-3.7.2.dmg',
              },
            ],
          }),
        };
      };

      const resolved = await resolveOfficialSebInstallers({ fetchFn: mockFetch, forceRefresh: true });
      expect(resolved.windows.version).toBe('3.10.3');
      expect(resolved.windows.filename).toBe('SEB_3.10.3.960_SetupBundle.exe');
      expect(resolved.windows.directFile).toBe(true);
      expect(resolved.macos.version).toBe('3.7.2');
      expect(resolved.macos.filename).toBe('SafeExamBrowser-3.7.2.dmg');
      expect(resolved.macos.directFile).toBe(true);

      // Cached result powers public endpoints without slow external fetches
      const installersRes = await request(app).get('/api/v1/seb/installers');
      expect(installersRes.status).toBe(200);
      expect(installersRes.body.data.windows.filename).toBe('SEB_3.10.3.960_SetupBundle.exe');
      expect(installersRes.body.data.macos.filename).toBe('SafeExamBrowser-3.7.2.dmg');

      const winRedirect = await request(app).get('/api/v1/seb/installers/download/windows');
      expect(winRedirect.status).toBe(302);
      expect(winRedirect.headers.location).toContain('SEB_3.10.3.960_SetupBundle.exe');

      const macRedirect = await request(app).get('/api/v1/seb/installers/download/macos');
      expect(macRedirect.status).toBe(302);
      expect(macRedirect.headers.location).toContain('SafeExamBrowser-3.7.2.dmg');

      const invalidRedirect = await request(app).get('/api/v1/seb/installers/download/linux');
      expect(invalidRedirect.status).toBe(400);

      // Fallback when GitHub API is unreachable still returns safe official release pages
      const offlineFallback = await resolveOfficialSebInstallers({
        fetchFn: async () => {
          throw new Error('offline');
        },
        forceRefresh: true,
      });
      expect(offlineFallback.windows.directFile).toBe(false);
      expect(offlineFallback.windows.url).toContain('SafeExamBrowser/seb-win-refactoring/releases');
      expect(offlineFallback.macos.directFile).toBe(false);
      expect(offlineFallback.macos.url).toContain('SafeExamBrowser/seb-mac/releases');
      clearSebInstallerCache();
    });
  });
});
