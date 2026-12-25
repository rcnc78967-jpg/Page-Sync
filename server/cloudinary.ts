import crypto from 'node:crypto';

export type CloudinaryUploadKind = 'image' | 'audio' | 'video';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  baseFolder: string;
}

export interface CloudinaryUploadSignature {
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  signature: string;
  resourceType: 'image' | 'video';
  maxBytes: number;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = (process.env['CLOUDINARY_CLOUD_NAME'] || '').trim();
  const apiKey = (process.env['CLOUDINARY_API_KEY'] || '').trim();
  const apiSecret = (process.env['CLOUDINARY_API_SECRET'] || '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;

  const rawFolder = (process.env['CLOUDINARY_UPLOAD_FOLDER'] || 'pagepulse/chatbots').trim();
  const cleanFolder = rawFolder
    .split('/')
    .map((seg) => seg.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join('/');

  return {
    cloudName,
    apiKey,
    apiSecret,
    baseFolder: cleanFolder || 'pagepulse/chatbots',
  };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig() !== null;
}

export function createSignedCloudinaryUpload(params: {
  config: CloudinaryConfig;
  kind: CloudinaryUploadKind;
  ownerKey: string;
}): CloudinaryUploadSignature {
  const { config, kind, ownerKey } = params;
  // Cloudinary stores both audio and video under resource_type = 'video'
  const resourceType: 'image' | 'video' = kind === 'image' ? 'image' : 'video';
  const maxBytes = kind === 'image' ? 10 * 1024 * 1024 : 25 * 1024 * 1024;
  const userHash = crypto.createHash('sha256').update(ownerKey).digest('hex').slice(0, 12);
  const folder = `${config.baseFolder}/${userHash}/${kind}`;
  const timestamp = Math.floor(Date.now() / 1000);

  // Cloudinary signature: sort signed params alphabetically, join key=value with '&', append api_secret, SHA-1 hex
  const stringToSign = `folder=${folder}&timestamp=${timestamp}`;
  const signature = crypto
    .createHash('sha1')
    .update(`${stringToSign}${config.apiSecret}`)
    .digest('hex');

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${resourceType}/upload`,
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    folder,
    signature,
    resourceType,
    maxBytes,
  };
}
