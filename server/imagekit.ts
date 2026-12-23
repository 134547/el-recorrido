export interface ImageKitConfigStatus {
  configured: boolean;
  hasPublicKey: boolean;
  hasPrivateKey: boolean;
  hasUrlEndpoint: boolean;
}

export function getImageKitConfigStatus(): ImageKitConfigStatus {
  const pub = process.env.IMAGEKIT_PUBLIC_KEY?.trim() || '';
  const priv = process.env.IMAGEKIT_PRIVATE_KEY?.trim() || '';
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT?.trim() || '';
  return {
    configured: Boolean(pub && priv && endpoint),
    hasPublicKey: Boolean(pub),
    hasPrivateKey: Boolean(priv),
    hasUrlEndpoint: Boolean(endpoint),
  };
}

export function isImageKitConfigured(): boolean {
  return getImageKitConfigStatus().configured;
}

export interface ImageKitUploadResult {
  fileId: string;
  url: string;
  hdUrl: string;
  thumbnailUrl: string;
  name: string;
  size: number;
  fileType: string;
}

export async function uploadToImageKit(params: {
  buffer: Buffer;
  fileName: string;
  mimeType?: string;
  folder?: string;
  tags?: string[];
}): Promise<ImageKitUploadResult> {
  const priv = process.env.IMAGEKIT_PRIVATE_KEY?.trim() || '';
  const endpoint = (process.env.IMAGEKIT_URL_ENDPOINT?.trim() || '').replace(/\/+$/, '');
  if (!priv || !endpoint) {
    throw new Error(
      'ImageKit is not configured yet. Add IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY, and IMAGEKIT_URL_ENDPOINT in Secrets.',
    );
  }

  const form = new FormData();
  const binaryBlob = new Blob([new Uint8Array(params.buffer)], {
    type: params.mimeType || 'application/octet-stream',
  });
  form.append('file', binaryBlob, params.fileName);
  form.append('fileName', params.fileName);
  form.append('folder', params.folder || '/tourmate');
  form.append('useUniqueFileName', 'true');
  if (params.tags && params.tags.length > 0) {
    form.append('tags', params.tags.join(','));
  }

  const authHeader = `Basic ${Buffer.from(`${priv}:`).toString('base64')}`;
  const resp = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
    },
    body: form,
  });

  const data = (await resp.json().catch(() => ({}))) as {
    fileId?: string;
    url?: string;
    thumbnailUrl?: string;
    name?: string;
    size?: number;
    fileType?: string;
    message?: string;
  };

  if (!resp.ok || !data.url || !data.fileId) {
    throw new Error(data.message || `ImageKit upload failed (HTTP ${resp.status}).`);
  }

  const isImg = data.fileType === 'image' || /\.(jpg|jpeg|png|webp|gif)$/i.test(data.url);
  const sep = data.url.includes('?') ? '&' : '?';
  const hdUrl = isImg ? `${data.url}${sep}tr=w-1600,q-85` : data.url;

  return {
    fileId: data.fileId,
    url: data.url,
    hdUrl,
    thumbnailUrl: data.thumbnailUrl || data.url,
    name: data.name || params.fileName,
    size: Number(data.size) || params.buffer.length,
    fileType: data.fileType || 'non-image',
  };
}

export async function deleteFromImageKit(fileId: string): Promise<void> {
  const priv = process.env.IMAGEKIT_PRIVATE_KEY?.trim() || '';
  if (!priv || !fileId) return;
  try {
    const authHeader = `Basic ${Buffer.from(`${priv}:`).toString('base64')}`;
    await fetch(`https://api.imagekit.io/v1/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: authHeader },
    });
  } catch {
    // Non-fatal remote cleanup
  }
}

export function isAllowedImageKitUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const configured = process.env.IMAGEKIT_URL_ENDPOINT?.trim();
    if (configured) {
      const cfg = new URL(configured);
      if (u.host === cfg.host) return true;
    }
    return u.host.endsWith('.imagekit.io');
  } catch {
    return false;
  }
}
