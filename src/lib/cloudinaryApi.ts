import { auth } from './firebase';

export type CloudinaryUploadKind = 'image' | 'audio' | 'video';

interface CloudinarySignResponse {
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  signature: string;
  resourceType: 'image' | 'video';
  maxBytes: number;
}

export interface CloudinaryUploadResult {
  url: string;
  bytes: number;
  originalFilename: string;
  format: string;
}

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']);
const AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
]);

export const CLOUDINARY_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const CLOUDINARY_MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export async function fetchCloudinaryStatus(): Promise<boolean> {
  try {
    const resp = await fetch('/api/cloudinary/status', { credentials: 'include' });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { configured?: unknown };
    return data.configured === true;
  } catch {
    return false;
  }
}

function validateFileBeforeUpload(file: File | Blob, kind: CloudinaryUploadKind): void {
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  const maxBytes = kind === 'image' ? CLOUDINARY_MAX_IMAGE_BYTES : CLOUDINARY_MAX_MEDIA_BYTES;

  if (file.size === 0) {
    throw new Error('ឯកសារទទេ មិនអាច Upload បានទេ។');
  }

  if (file.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      `ទំហំឯកសារធំពេក (${(file.size / (1024 * 1024)).toFixed(1)} MB) — អតិបរមា ${limitMb} MB។`,
    );
  }

  if (kind === 'image' && mime && !IMAGE_MIMES.has(mime)) {
    throw new Error('គាំទ្រតែរូបភាព JPG, PNG, WebP ឬ GIF ប៉ុណ្ណោះ។');
  }
  if (kind === 'video' && mime && !VIDEO_MIMES.has(mime)) {
    throw new Error('គាំទ្រតែវីដេអូ MP4, WebM ឬ MOV ប៉ុណ្ណោះ (ណែនាំ MP4 សម្រាប់ Messenger)។');
  }
  if (kind === 'audio' && mime && !AUDIO_MIMES.has(mime) && mime !== 'video/webm') {
    throw new Error('គាំទ្រតែឯកសារសំឡេង MP3, M4A, OGG, WebM, WAV ឬ AAC ប៉ុណ្ណោះ។');
  }
}

function normalizeCloudinaryDeliveryUrl(
  rawUrl: string,
  cloudName: string,
  kind: CloudinaryUploadKind,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Link ទទួលបានពី Cloudinary មិនត្រឹមត្រូវទេ។');
  }
  const expectedPrefix = `/${encodeURIComponent(cloudName)}/`;
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'res.cloudinary.com' ||
    !parsed.pathname.startsWith(expectedPrefix)
  ) {
    throw new Error('Link ទទួលបានពី Cloudinary មិនមានសុវត្ថិភាព។');
  }

  // Convert browser-recorded .webm audio to .mp3 via Cloudinary delivery URL for broad Messenger/iOS compatibility
  if (kind === 'audio' && parsed.pathname.toLowerCase().endsWith('.webm')) {
    parsed.pathname = parsed.pathname.replace(/\.webm$/i, '.mp3');
  }

  return parsed.toString();
}

export async function uploadMediaToCloudinary(params: {
  file: File | Blob;
  filename: string;
  kind: CloudinaryUploadKind;
  onProgress?: (percent: number) => void;
}): Promise<CloudinaryUploadResult> {
  const { file, filename, kind, onProgress } = params;
  validateFileBeforeUpload(file, kind);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    const idToken = await currentUser.getIdToken();
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }
  }

  const signResp = await fetch('/api/cloudinary/sign', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ kind }),
  });

  const signData = (await signResp.json().catch(() => ({}))) as Partial<CloudinarySignResponse> & {
    error?: string;
  };
  if (!signResp.ok || !signData.uploadUrl || !signData.signature || !signData.apiKey || !signData.cloudName || !signData.folder || !signData.timestamp) {
    throw new Error(
      signData.error ||
        'មិនអាចរៀបចំការ Upload ទៅ Cloudinary បានទេ។ សូមពិនិត្យការកំណត់ Cloudinary API Keys។',
    );
  }

  const formData = new FormData();
  formData.append('file', file, filename);
  formData.append('api_key', signData.apiKey);
  formData.append('timestamp', String(signData.timestamp));
  formData.append('folder', signData.folder);
  formData.append('signature', signData.signature);

  const uploadUrl = signData.uploadUrl;
  const cloudName = signData.cloudName;

  const responseData = await new Promise<{
    secure_url?: unknown;
    bytes?: unknown;
    original_filename?: unknown;
    format?: unknown;
    error?: { message?: string };
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl, true);
    xhr.timeout = 120_000;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        reject(new Error('ការឆ្លើយតបពី Cloudinary មិនត្រឹមត្រូវទេ។'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(json);
      } else {
        const errObj = json['error'] as { message?: string } | undefined;
        reject(
          new Error(
            errObj?.message || `Upload ទៅ Cloudinary បរាជ័យ (HTTP ${xhr.status})។`,
          ),
        );
      }
    };

    xhr.onerror = () => reject(new Error('បាត់បង់ការតភ្ជាប់អ៊ីនធឺណិតពេល Upload ទៅ Cloudinary។'));
    xhr.ontimeout = () => reject(new Error('ការ Upload ទៅ Cloudinary យូរពេក (Timeout)។'));
    xhr.send(formData);
  });

  if (typeof responseData.secure_url !== 'string' || !responseData.secure_url) {
    throw new Error('Cloudinary មិនបានត្រឡប់ Link ឯកសារមកវិញទេ។');
  }

  onProgress?.(100);
  const url = normalizeCloudinaryDeliveryUrl(responseData.secure_url, cloudName, kind);

  return {
    url,
    bytes: typeof responseData.bytes === 'number' ? responseData.bytes : file.size,
    originalFilename:
      typeof responseData.original_filename === 'string' && responseData.original_filename
        ? responseData.original_filename
        : filename,
    format: typeof responseData.format === 'string' ? responseData.format : '',
  };
}
