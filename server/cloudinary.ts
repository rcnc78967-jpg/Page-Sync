import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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

let cachedFirebaseApiKey: string | null = null;

function getFirebaseWebApiKey(): string {
  const envKey = (process.env['FIREBASE_WEB_API_KEY'] || '').trim();
  if (envKey) return envKey;
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: unknown };
    cachedFirebaseApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
  } catch {
    cachedFirebaseApiKey = '';
  }
  return cachedFirebaseApiKey;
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

export async function verifyFirebaseIdToken(
  authorizationHeader: string | undefined,
): Promise<{ uid: string; emailVerified: boolean } | null> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authorizationHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) {
    return null;
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) {
    return null;
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: unknown; emailVerified?: unknown; disabled?: unknown }>;
    };
    const user = data.users?.[0];
    if (!user || typeof user.localId !== 'string' || !user.localId || user.disabled === true) {
      return null;
    }
    return {
      uid: user.localId,
      emailVerified: user.emailVerified === true,
    };
  } catch {
    return null;
  }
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
