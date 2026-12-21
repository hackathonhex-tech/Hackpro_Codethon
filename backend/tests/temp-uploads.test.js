import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';

describe('Platform Settings & Role-Based Temporary File Uploads (Admin + Created Roles Only)', () => {
  let app;
  let superAdminToken;
  let studentToken;
  let staffRoleAToken;
  let staffRoleAId;
  let staffRoleBToken;
  let staffRoleBId;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: env.SUPER_ADMIN_EMAIL || 'superadmin@hackpro.dev',
        password: env.SUPER_ADMIN_PASSWORD || 'SuperAdmin@2026!',
      });
    superAdminToken = adminLogin.body.data.accessToken;

    const s1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026001', password: env.DEFAULT_STUDENT_PASSWORD });
    studentToken = s1Login.body.data.accessToken;

    // Create two custom staff sub-roles WITHOUT any explicit temp_uploads permissions
    const roleARes = await request(app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Coordinator Role A',
        description: 'Custom staff role A',
        permissions: ['dashboard.view'],
      });
    staffRoleAId = roleARes.body.data.id;

    const staffARes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Staff User A',
        email: `staffa_${Date.now()}@hackpro.dev`,
        password: 'StaffPassword123!',
        roleId: staffRoleAId,
      });

    const staffALogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: staffARes.body.data.email, password: 'StaffPassword123!' });
    staffRoleAToken = staffALogin.body.data.accessToken;

    const roleBRes = await request(app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Coordinator Role B',
        description: 'Custom staff role B',
        permissions: ['dashboard.view'],
      });
    staffRoleBId = roleBRes.body.data.id;

    const staffBRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Staff User B',
        email: `staffb_${Date.now()}@hackpro.dev`,
        password: 'StaffPassword123!',
        roleId: staffRoleBId,
      });

    const staffBLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: staffBRes.body.data.email, password: 'StaffPassword123!' });
    staffRoleBToken = staffBLogin.body.data.accessToken;
  });

  it('defaults OFF, blocks students completely, and grants created staff roles upload access when turned ON in Settings', async () => {
    const pubBefore = await request(app).get('/api/v1/settings/public');
    expect(pubBefore.status).toBe(200);
    expect(pubBefore.body.data.tempUploadEnabled).toBe(false);

    // Feature OFF blocks even staff & admin from listing
    const offRes = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${staffRoleAToken}`);
    expect(offRes.status).toBe(403);

    // Super Admin turns ON Temporary Upload feature in Settings with All Created Roles allowed
    const enableRes = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        tempUploadEnabled: true,
        tempUploadAllowAllCreatedRoles: true,
        tempUploadMaxFileSizeMb: 100,
      });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.data.tempUploadEnabled).toBe(true);

    // Students are ALWAYS blocked even when feature is ON
    const studentList = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentList.status).toBe(403);

    const studentPresign = await request(app)
      .post('/api/v1/temp-uploads/presign')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ filename: 'hack.pdf', sizeBytes: 100 });
    expect(studentPresign.status).toBe(403);
  });

  it('allows created roles to upload all formats/folders when enabled, enforces role filtering, and lets Admin download & delete', async () => {
    // Staff Role A uploads Excel + 2-file folder (PDF + ZIP)
    const excelBytes = Buffer.from('PK\x03\x04dummy-xlsx-content');
    const preExcel = await request(app)
      .post('/api/v1/temp-uploads/presign')
      .set('Authorization', `Bearer ${staffRoleAToken}`)
      .send({
        filename: 'attendance_report.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes: excelBytes.length,
        note: 'Uploaded by Coordinator A',
      });
    expect(preExcel.status).toBe(200);

    const putExcel = await request(app)
      .put(`/api/v1${preExcel.body.data.uploadUrl}`)
      .set('Authorization', `Bearer ${staffRoleAToken}`)
      .set('Content-Type', 'application/octet-stream')
      .send(excelBytes);
    expect(putExcel.status).toBe(201);

    const confExcel = await request(app)
      .post('/api/v1/temp-uploads/confirm')
      .set('Authorization', `Bearer ${staffRoleAToken}`)
      .send({
        uploadId: preExcel.body.data.uploadId,
        key: preExcel.body.data.key,
        storageMode: 'local',
        filename: 'attendance_report.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes: excelBytes.length,
        note: 'Uploaded by Coordinator A',
      });
    expect(confExcel.status).toBe(201);
    const excelFileId = confExcel.body.data.id;

    // Upload a 2-file folder from Staff Role A
    const folderGroupId = 'fld-staff-bundle-001';
    for (const entry of [
      { name: 'instructions.pdf', rel: 'contest_assets/instructions.pdf', body: Buffer.from('%PDF-1.4 test'), mime: 'application/pdf' },
      { name: 'tests.zip', rel: 'contest_assets/nested/tests.zip', body: Buffer.from('PK\x05\x06zip'), mime: 'application/zip' },
    ]) {
      const pre = await request(app)
        .post('/api/v1/temp-uploads/presign')
        .set('Authorization', `Bearer ${staffRoleAToken}`)
        .send({
          filename: entry.name,
          relativePath: entry.rel,
          folderName: 'contest_assets',
          folderGroupId,
          contentType: entry.mime,
          sizeBytes: entry.body.length,
        });
      expect(pre.status).toBe(200);

      await request(app)
        .put(`/api/v1${pre.body.data.uploadUrl}`)
        .set('Authorization', `Bearer ${staffRoleAToken}`)
        .set('Content-Type', 'application/octet-stream')
        .send(entry.body);

      await request(app)
        .post('/api/v1/temp-uploads/confirm')
        .set('Authorization', `Bearer ${staffRoleAToken}`)
        .send({
          uploadId: pre.body.data.uploadId,
          key: pre.body.data.key,
          storageMode: 'local',
          filename: entry.name,
          relativePath: entry.rel,
          folderName: 'contest_assets',
          folderGroupId,
          contentType: entry.mime,
          sizeBytes: entry.body.length,
        });
    }

    // Staff Role A CANNOT delete their own or anyone else's file (Admin-only delete)
    const staffDelete = await request(app)
      .delete(`/api/v1/temp-uploads/${excelFileId}`)
      .set('Authorization', `Bearer ${staffRoleAToken}`);
    expect(staffDelete.status).toBe(403);

    // Restrict Settings to ONLY Role A (so Role B is blocked)
    const restrictRes = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        tempUploadAllowAllCreatedRoles: false,
        tempUploadAllowedRoleIds: [staffRoleAId],
      });
    expect(restrictRes.status).toBe(200);

    const roleBBlocked = await request(app)
      .post('/api/v1/temp-uploads/presign')
      .set('Authorization', `Bearer ${staffRoleBToken}`)
      .send({ filename: 'not_allowed.pdf', sizeBytes: 50 });
    expect(roleBBlocked.status).toBe(403);

    const roleAStillAllowed = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${staffRoleAToken}`);
    expect(roleAStillAllowed.status).toBe(200);

    // Admin sees all uploads, downloads Excel & folder ZIP, and deletes them
    const adminList = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.items.some((i) => i.id === excelFileId)).toBe(true);

    const binaryParser = (res, callback) => {
      const data = [];
      res.on('data', (chunk) => data.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(data)));
    };

    const dlInfo = await request(app)
      .get(`/api/v1/temp-uploads/${excelFileId}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(dlInfo.status).toBe(200);

    const adminBlob = await request(app)
      .get(`/api/v1${dlInfo.body.data.downloadPath}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(adminBlob.status).toBe(200);
    expect(Buffer.from(adminBlob.body).equals(excelBytes)).toBe(true);

    const adminZip = await request(app)
      .get(`/api/v1/temp-uploads/folder/${folderGroupId}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(adminZip.status).toBe(200);
    expect(adminZip.headers['content-type']).toContain('application/zip');
    expect(Buffer.from(adminZip.body).subarray(0, 2).toString('utf8')).toBe('PK');

    // Admin deletes file & folder
    const delFile = await request(app)
      .delete(`/api/v1/temp-uploads/${excelFileId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(delFile.status).toBe(200);

    const delFolder = await request(app)
      .delete(`/api/v1/temp-uploads/folder/${folderGroupId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(delFolder.status).toBe(200);
    expect(delFolder.body.data.deletedCount).toBe(2);

    // Turn feature back OFF
    const offAgain = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tempUploadEnabled: false });
    expect(offAgain.status).toBe(200);
  });
});
