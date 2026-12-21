import fs from 'fs';
import { tempUploadsService } from './tempUploads.service.js';
import { successResponse } from '../../utils/response.js';

export class TempUploadsController {
  async presign(req, res) {
    const data = await tempUploadsService.presignUpload(req.user, req.body || {});
    return successResponse(res, data);
  }

  async uploadLocalBlob(req, res) {
    const data = await tempUploadsService.saveLocalBlob(req.user, req.params.uploadId, req.body);
    return successResponse(res, data, 201);
  }

  async confirm(req, res) {
    const data = await tempUploadsService.confirmUpload(req.user, req.body || {});
    return successResponse(res, data, 201);
  }

  async list(req, res) {
    const data = await tempUploadsService.listUploads(req.user, req.query || {});
    return successResponse(res, data);
  }

  async getDownloadInfo(req, res) {
    const data = await tempUploadsService.getDownloadInfo(req.user, req.params.id);
    return successResponse(res, data);
  }

  async streamLocalDownload(req, res) {
    const { record, blobPath } = await tempUploadsService.getLocalFileStreamInfo(req.user, req.params.id);
    const cleanName = String(record.filename || 'download').replace(/[\r\n"\\]/g, '_');
    const encoded = encodeURIComponent(String(record.filename || 'download'));
    res.setHeader('Content-Type', record.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${cleanName}"; filename*=UTF-8''${encoded}`);
    return fs.createReadStream(blobPath).pipe(res);
  }

  async downloadFolderZip(req, res) {
    const { filename, zipBuffer } = await tempUploadsService.buildFolderZip(req.user, req.params.folderGroupId);
    const cleanName = String(filename || 'folder.zip').replace(/[\r\n"\\]/g, '_');
    const encoded = encodeURIComponent(String(filename || 'folder.zip'));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${cleanName}"; filename*=UTF-8''${encoded}`);
    res.setHeader('Content-Length', zipBuffer.length);
    return res.send(zipBuffer);
  }

  async remove(req, res) {
    const data = await tempUploadsService.deleteFile(req.user, req.params.id);
    return successResponse(res, data);
  }

  async removeFolder(req, res) {
    const data = await tempUploadsService.deleteFolder(req.user, req.params.folderGroupId);
    return successResponse(res, data);
  }

  async purgeExpired(req, res) {
    const data = await tempUploadsService.purgeExpired(req.user);
    return successResponse(res, data);
  }
}

export const tempUploadsController = new TempUploadsController();
