'use strict';
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../../config/env');

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md', 'text/csv': 'csv' };
const UPLOAD_ROOT = path.resolve(__dirname, '../../../uploads');

/** Generates an unguessable object key; original filenames are never used as paths. */
function makeKey(folder, mimetype, originalName = '') {
  const ext = EXT[mimetype] || (path.extname(originalName).replace('.', '').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin');
  const safeFolder = String(folder).replace(/[^a-z0-9/_-]/gi, '');
  return `${safeFolder}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
}

const localProvider = {
  name: 'local',
  async put(key, buffer) {
    const full = path.join(UPLOAD_ROOT, key);
    if (!full.startsWith(UPLOAD_ROOT)) throw new Error('Invalid storage key');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buffer);
    return { key, url: `${env.PUBLIC_API_URL}/uploads/${key}` };
  },
  async get(key) {
    const full = path.join(UPLOAD_ROOT, key);
    if (!full.startsWith(UPLOAD_ROOT)) throw new Error('Invalid storage key');
    return fs.readFile(full);
  },
  async remove(key) {
    const full = path.join(UPLOAD_ROOT, key);
    if (!full.startsWith(UPLOAD_ROOT)) return;
    await fs.rm(full, { force: true });
  },
};

function s3Provider() {
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const client = new S3Client({
    region: env.STORAGE_REGION,
    endpoint: env.STORAGE_ENDPOINT, // set for Cloudflare R2 / MinIO
    forcePathStyle: Boolean(env.STORAGE_ENDPOINT),
    credentials: { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY },
  });
  const publicBase = env.STORAGE_PUBLIC_URL || `${env.STORAGE_ENDPOINT}/${env.STORAGE_BUCKET}`;
  return {
    name: env.STORAGE_PROVIDER,
    async put(key, buffer, mimetype) {
      await client.send(new PutObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key, Body: buffer, ContentType: mimetype }));
      return { key, url: `${publicBase}/${key}` };
    },
    async get(key) {
      const out = await client.send(new GetObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key }));
      return Buffer.from(await out.Body.transformToByteArray());
    },
    async remove(key) { await client.send(new DeleteObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key })); },
  };
}

let provider;
function getStorage() {
  if (!provider) provider = env.STORAGE_PROVIDER === 'local' ? localProvider : s3Provider();
  return provider;
}

async function uploadFile(file, folder) {
  const key = makeKey(folder, file.mimetype, file.originalname);
  const res = await getStorage().put(key, file.buffer, file.mimetype);
  return { ...res, mimeType: file.mimetype, size: file.size, originalName: String(file.originalname).slice(0, 200) };
}

module.exports = { getStorage, uploadFile, UPLOAD_ROOT };
