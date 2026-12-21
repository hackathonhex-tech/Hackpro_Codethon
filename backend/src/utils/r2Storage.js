import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

let r2Client = null;

export function isR2Configured() {
  return Boolean(
    env.R2_ACCOUNT_ID &&
    env.R2_ENDPOINT &&
    env.R2_ACCESS_KEY_ID &&
    env.R2_SECRET_ACCESS_KEY &&
    env.R2_BUCKET_NAME
  );
}

export function getR2Client() {
  if (!isR2Configured()) return null;
  if (!r2Client) {
    r2Client = new S3Client({
      region: 'auto',
      endpoint: env.R2_ENDPOINT,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      },
    });
  }
  return r2Client;
}

export async function createPresignedUploadUrl({ key, contentType, expiresIn = 120 }) {
  const client = getR2Client();
  if (!client) return null;
  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: key,
    ContentType: contentType,
  });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn });
  return {
    uploadUrl,
    key,
    bucket: env.R2_BUCKET_NAME,
    expiresIn,
  };
}

export async function createPresignedReadUrl({ key, expiresIn = 900, downloadFilename = null }) {
  if (!key) return null;
  const client = getR2Client();
  if (!client) return null;
  const commandInput = {
    Bucket: env.R2_BUCKET_NAME,
    Key: key,
  };
  if (downloadFilename) {
    const cleanName = String(downloadFilename).replace(/[\r\n"\\]/g, '_');
    const encoded = encodeURIComponent(String(downloadFilename));
    commandInput.ResponseContentDisposition = `attachment; filename="${cleanName}"; filename*=UTF-8''${encoded}`;
  }
  const command = new GetObjectCommand(commandInput);
  return getSignedUrl(client, command, { expiresIn });
}

export async function getObjectBufferFromR2(key) {
  if (!key) return null;
  const client = getR2Client();
  if (!client) return null;
  const command = new GetObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: key,
  });
  const response = await client.send(command);
  if (!response?.Body) return Buffer.alloc(0);
  const chunks = [];
  for await (const chunk of response.Body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function deleteObjectFromR2(key) {
  if (!key) return false;
  const client = getR2Client();
  if (!client) return false;
  const command = new DeleteObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: key,
  });
  await client.send(command);
  return true;
}

export async function uploadBufferToR2({ key, buffer, contentType }) {
  const client = getR2Client();
  if (!client) return null;
  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  });
  await client.send(command);
  return { key, bucket: env.R2_BUCKET_NAME };
}
