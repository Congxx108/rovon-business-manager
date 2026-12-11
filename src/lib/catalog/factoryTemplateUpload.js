import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getDataSource } from './dataSource.js';
import { getSupabaseConfig } from './supabaseRest.js';
import { validateFactoryTemplateImage } from './factoryTemplateImage.js';

const bucket = 'catalog-template-staging';
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function storage() {
  if (getDataSource() !== 'unified') throw new Error('当前环境不支持大模板直传。');
  const { url, serviceRoleKey } = getSupabaseConfig();
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(bucket);
}

export async function prepareFactoryTemplateUpload(userId, image) {
  validateFactoryTemplateImage(image);
  const uploadId = randomUUID();
  const { data, error } = await storage().createSignedUploadUrl(userId + '/' + uploadId, { upsert: false });
  if (error) throw new Error('暂时无法创建模板上传链接，请重试。');
  return { uploadId, url: data.signedUrl };
}

export async function withFactoryTemplateUpload(userId, uploadId, save) {
  if (typeof uploadId !== 'string' || !uuidPattern.test(uploadId)) throw new Error('模板上传编号无效。');
  const objectPath = userId + '/' + uploadId;
  const bucket = storage();
  const { data: image, error } = await bucket.download(objectPath);
  if (error) throw new Error('找不到刚上传的模板，请重新上传。');
  try {
    validateFactoryTemplateImage(image);
    return await save(image);
  } finally {
    const { error: cleanupError } = await bucket.remove([objectPath]);
    if (cleanupError) console.warn('A temporary factory template could not be removed.');
  }
}
