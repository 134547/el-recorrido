import { getAuthBearerHeaders } from './firebase.ts';
import { ALLOWED_EXTENSIONS, MAX_DEFAULT_UPLOAD_MB, getFileExtension } from './files.ts';

export interface UploadResult {
  fileId: string;
  url: string;
  hdUrl?: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  isPublic: boolean;
  deduplicated: boolean;
  driveQueueStatus?: string;
  driveFileId?: string;
}

export interface UploadHandle {
  promise: Promise<UploadResult>;
  cancel: () => void;
}

function readFileAsBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageForUpload(file: File): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
  const lower = file.name.toLowerCase();
  const isCompressible =
    (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lower)) &&
    !file.type.includes('gif') &&
    !file.type.includes('svg') &&
    !lower.endsWith('.gif') &&
    !lower.endsWith('.svg');

  // Keep photos up to 3 MB completely untouched in original full resolution (fits serverless body limit after base64)
  const MAX_ORIGINAL_BYTES = 3 * 1024 * 1024;
  if (!isCompressible || file.size <= MAX_ORIGINAL_BYTES) {
    return { blob: file, fileName: file.name, mimeType: file.type || 'application/octet-stream' };
  }

  const encodeAttempt = (img: HTMLImageElement, maxEdge: number, quality: number): Promise<Blob | null> => {
    let { width, height } = img;
    if (width > maxEdge || height > maxEdge) {
      if (width >= height) {
        height = Math.round((height * maxEdge) / width);
        width = maxEdge;
      } else {
        width = Math.round((width * maxEdge) / height);
        height = maxEdge;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    return new Promise((res) => {
      canvas.toBlob((b) => res(b), 'image/jpeg', quality);
    });
  };

  return new Promise((resolve) => {
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        // High-quality progressive ladder: start at 4K (3840px, q=0.92) so deep zoom stays crisp
        const ladder: Array<[number, number]> = [
          [3840, 0.92],
          [3072, 0.9],
          [2560, 0.88],
          [2048, 0.85],
        ];
        const targetMaxBytes = 3.1 * 1024 * 1024;
        let bestBlob: Blob | null = null;
        for (const [edge, q] of ladder) {
          const outBlob = await encodeAttempt(img, edge, q);
          if (outBlob) {
            bestBlob = outBlob;
            if (outBlob.size <= targetMaxBytes) break;
          }
        }
        URL.revokeObjectURL(imgUrl);
        if (!bestBlob || bestBlob.size >= file.size) {
          resolve({ blob: file, fileName: file.name, mimeType: file.type || 'image/jpeg' });
          return;
        }
        const nextName = file.name.replace(/\.[^.]+$/, '.jpg');
        resolve({ blob: bestBlob, fileName: nextName, mimeType: 'image/jpeg' });
      } catch {
        URL.revokeObjectURL(imgUrl);
        resolve({ blob: file, fileName: file.name, mimeType: file.type || 'image/jpeg' });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(imgUrl);
      resolve({ blob: file, fileName: file.name, mimeType: file.type || 'application/octet-stream' });
    };
    img.src = imgUrl;
  });
}

export function validateFileForUpload(file: File, maxSizeMb = MAX_DEFAULT_UPLOAD_MB): string | null {
  const ext = getFileExtension(file.name);
  if (!ext || !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return `"${file.name}" has an unsupported format (.${ext || 'none'}).`;
  }
  if (file.size === 0) {
    return `"${file.name}" is empty.`;
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return `"${file.name}" exceeds the ${maxSizeMb} MB limit.`;
  }
  return null;
}

export function uploadFileWithProgress(
  file: File,
  opts: {
    isPublic?: boolean;
    maxSizeMb?: number;
    folder?: string;
    driveContext?:
      | 'gallery'
      | 'gallery_group'
      | 'gallery_individual'
      | 'group_chat'
      | 'personal_chat'
      | 'profile_photo'
      | 'tour_info'
      | 'report'
      | 'document'
      | 'auto';
    conversationId?: string;
    groupId?: string;
    onProgress?: (pct: number) => void;
  },
): UploadHandle {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;

  const promise = (async (): Promise<UploadResult> => {
    const errMsg = validateFileForUpload(file, opts.maxSizeMb ?? MAX_DEFAULT_UPLOAD_MB);
    if (errMsg) throw new Error(errMsg);

    const authHeaders = await getAuthBearerHeaders();
    if (!authHeaders.Authorization) throw new Error('Please sign in before uploading files.');

    opts.onProgress?.(6);
    const prepared = await compressImageForUpload(file);
    if (cancelled) throw new Error('Upload cancelled.');

    const base64Data = await readFileAsBase64(prepared.blob);
    if (cancelled) throw new Error('Upload cancelled.');

    return new Promise<UploadResult>((resolve, reject) => {
      xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/media/upload', true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('Authorization', authHeaders.Authorization);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && opts.onProgress) {
          opts.onProgress(Math.min(96, 10 + Math.round((ev.loaded / ev.total) * 86)));
        }
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr?.responseText || '{}');
          if (xhr && xhr.status >= 200 && xhr.status < 300) {
            opts.onProgress?.(100);
            resolve(parsed as UploadResult);
          } else {
            reject(new Error(parsed.error || `Upload failed (HTTP ${xhr?.status}).`));
          }
        } catch {
          reject(new Error('Unexpected response from upload server.'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading file.'));
      xhr.onabort = () => reject(new Error('Upload cancelled.'));

      xhr.send(
        JSON.stringify({
          originalName: prepared.fileName,
          mimeType: prepared.mimeType,
          base64Data,
          isPublic: Boolean(opts.isPublic),
          maxSizeMb: opts.maxSizeMb ?? MAX_DEFAULT_UPLOAD_MB,
          driveContext: opts.driveContext || 'auto',
          conversationId: opts.conversationId,
          groupId: opts.groupId,
        }),
      );
    });
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      xhr?.abort();
    },
  };
}

export async function downloadZipFromServer(
  items: Array<{ name: string; url: string; fileId?: string }>,
  zipName = 'TourMate_Wayanad_Photos.zip',
): Promise<void> {
  const authHeaders = await getAuthBearerHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };

  const resp = await fetch('/api/media/zip', {
    method: 'POST',
    headers,
    body: JSON.stringify({ items, zipName }),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.error || 'Could not generate ZIP download.');
  }
  const blob = await resp.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = zipName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}

export function triggerSingleDownload(url: string, filename: string, quality: 'original' | 'hd' = 'original') {
  let target = url;
  if (quality === 'hd' && url.startsWith('/api/media/') && !url.includes('?')) {
    target = `${url}?quality=hd`;
  }
  const a = document.createElement('a');
  a.href = target;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
