import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';

describe('Platform Settings & Role-Based Temporary File Uploads', () => {
  let app;
  let superAdminToken;
  let student1Token;
  let student2Token;
  let viewerStaffToken;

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
    student1Token = s1Login.body.data.accessToken;

    const s2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026002', password: env.DEFAULT_STUDENT_PASSWORD });
    student2Token = s2Login.body.data.accessToken;

    // Create a custom sub-role with ONLY temp_uploads.view (no delete/upload/download)
    const roleRes = await request(app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Temp File Viewer Only',
        description: 'View only access to temp uploads',
        permissions: ['temp_uploads.view'],
      });
    const roleId = roleRes.body.data.id;

    const staffRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Viewer Staff',
        email: `viewer_${Date.now()}@hackpro.dev`,
        password: 'StaffPassword123!',
        roleId,
      });

    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: staffRes.body.data.email,
        password: 'StaffPassword123!',
      });
    viewerStaffToken = staffLogin.body.data.accessToken;
  });

  it('defaults temporary uploads to OFF, blocks student from Settings, and toggles ON via Admin', async () => {
    const pubBefore = await request(app).get('/api/v1/settings/public');
    expect(pubBefore.status).toBe(200);
    expect(pubBefore.body.data.tempUploadEnabled).toBe(false);

    // Feature disabled blocks access
    const disabledList = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(disabledList.status).toBe(403);

    // Student cannot read or modify admin settings
    const studentSettingsGet = await request(app)
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${student1Token}`);
    expect(studentSettingsGet.status).toBe(403);

    const studentSettingsPatch = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ tempUploadEnabled: true });
    expect(studentSettingsPatch.status).toBe(403);

    // Super Admin turns ON Temporary Upload feature
    const enableRes = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tempUploadEnabled: true, tempUploadMaxFileSizeMb: 100 });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.data.tempUploadEnabled).toBe(true);
    expect(enableRes.body.data.tempUploadMaxFileSizeMb).toBe(100);

    const pubAfter = await request(app).get('/api/v1/settings/public');
    expect(pubAfter.body.data.tempUploadEnabled).toBe(true);
  });

  it('accepts Excel, PDF, ZIP, and Folders, isolates students, enforces RBAC, and lets Admin download & delete', async () => {
    // Student 1 uploads an Excel file
    const excelBytes = Buffer.from('PK\x03\x04dummy-xlsx-content');
    const preExcel = await request(app)
      .post('/api/v1/temp-uploads/presign')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        filename: 'results_sheet.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes: excelBytes.length,
        note: 'Excel sheet',
      });
    expect(preExcel.status).toBe(200);
    expect(preExcel.body.data.mode).toBe('local');

    const putExcel = await request(app)
      .put(`/api/v1${preExcel.body.data.uploadUrl}`)
      .set('Authorization', `Bearer ${student1Token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(excelBytes);
    expect(putExcel.status).toBe(201);

    const confExcel = await request(app)
      .post('/api/v1/temp-uploads/confirm')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({
        uploadId: preExcel.body.data.uploadId,
        key: preExcel.body.data.key,
        storageMode: 'local',
        filename: 'results_sheet.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        sizeBytes: excelBytes.length,
        note: 'Excel sheet',
      });
    expect(confExcel.status).toBe(201);
    const excelFileId = confExcel.body.data.id;

    // Student 1 uploads a 2-file folder (PDF + JSON/other)
    const folderGroupId = 'fld-test-project-001';
    for (const entry of [
      { name: 'report.pdf', rel: 'submission_folder/report.pdf', body: Buffer.from('%PDF-1.4 fake'), mime: 'application/pdf' },
      { name: 'archive.zip', rel: 'submission_folder/sub/archive.zip', body: Buffer.from('PK\x05\x06zip'), mime: 'application/zip' },
    ]) {
      const pre = await request(app)
        .post('/api/v1/temp-uploads/presign')
        .set('Authorization', `Bearer ${student1Token}`)
        .send({
          filename: entry.name,
          relativePath: entry.rel,
          folderName: 'submission_folder',
          folderGroupId,
          contentType: entry.mime,
          sizeBytes: entry.body.length,
        });
      expect(pre.status).toBe(200);

      const put = await request(app)
        .put(`/api/v1${pre.body.data.uploadUrl}`)
        .set('Authorization', `Bearer ${student1Token}`)
        .set('Content-Type', 'application/octet-stream')
        .send(entry.body);
      expect(put.status).toBe(201);

      const conf = await request(app)
        .post('/api/v1/temp-uploads/confirm')
        .set('Authorization', `Bearer ${student1Token}`)
        .send({
          uploadId: pre.body.data.uploadId,
          key: pre.body.data.key,
          storageMode: 'local',
          filename: entry.name,
          relativePath: entry.rel,
          folderName: 'submission_folder',
          folderGroupId,
          contentType: entry.mime,
          sizeBytes: entry.body.length,
        });
      expect(conf.status).toBe(201);
    }

    // Student 2 cannot see or download Student 1's Excel file
    const s2List = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2List.status).toBe(200);
    expect(s2List.body.data.items.some((i) => i.id === excelFileId)).toBe(false);

    const s2DownloadS1 = await request(app)
      .get(`/api/v1/temp-uploads/${excelFileId}/download`)
      .set('Authorization', `Bearer ${student2Token}`);
    expect(s2DownloadS1.status).toBe(403);

    // Student 1 cannot delete their own file when tempUploadAllowStudentDelete=false
    const s1Delete = await request(app)
      .delete(`/api/v1/temp-uploads/${excelFileId}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(s1Delete.status).toBe(403);

    // Sub-role with ONLY temp_uploads.view can list, but CANNOT download or delete
    const viewerList = await request(app)
      .get('/api/v1/temp-uploads')
      .set('Authorization', `Bearer ${viewerStaffToken}`);
    expect(viewerList.status).toBe(200);
    expect(viewerList.body.data.items.length).toBeGreaterThanOrEqual(3);

    const viewerDownload = await request(app)
      .get(`/api/v1/temp-uploads/${excelFileId}/download`)
      .set('Authorization', `Bearer ${viewerStaffToken}`);
    expect(viewerDownload.status).toBe(403);

    const viewerDelete = await request(app)
      .delete(`/api/v1/temp-uploads/${excelFileId}`)
      .set('Authorization', `Bearer ${viewerStaffToken}`);
    expect(viewerDelete.status).toBe(403);

    // Admin downloads the Excel file
    const adminDownloadInfo = await request(app)
      .get(`/api/v1/temp-uploads/${excelFileId}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminDownloadInfo.status).toBe(200);
    expect(adminDownloadInfo.body.data.downloadPath).toBe(`/temp-uploads/local-download/${excelFileId}`);

    const binaryParser = (res, callback) => {
      const data = [];
      res.on('data', (chunk) => data.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(data)));
    };

    const adminBlob = await request(app)
      .get(`/api/v1${adminDownloadInfo.body.data.downloadPath}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(adminBlob.status).toBe(200);
    expect(Buffer.from(adminBlob.body).equals(excelBytes)).toBe(true);

    // Admin downloads the entire uploaded folder as ZIP
    const adminZip = await request(app)
      .get(`/api/v1/temp-uploads/folder/${folderGroupId}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(adminZip.status).toBe(200);
    expect(adminZip.headers['content-type']).toContain('application/zip');
    expect(Buffer.from(adminZip.body).subarray(0, 2).toString('utf8')).toBe('PK');

    // Admin deletes the standalone file & the folder
    const adminDelFile = await request(app)
      .delete(`/api/v1/temp-uploads/${excelFileId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminDelFile.status).toBe(200);

    const adminDelFolder = await request(app)
      .delete(`/api/v1/temp-uploads/folder/${folderGroupId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminDelFolder.status).toBe(200);
    expect(adminDelFolder.body.data.deletedCount).toBe(2);

    // Turn feature back OFF
    const disableRes = await request(app)
      .patch('/api/v1/settings')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tempUploadEnabled: false });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.tempUploadEnabled).toBe(false);
  });
});
